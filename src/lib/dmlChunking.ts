export type DmlChunkOperation = 'insert' | 'update' | 'upsert' | 'delete';
export type DmlTxExecutionMode = 'synchronous' | 'queueable-chain' | 'batch-apex';
export type DmlAccessLevel = 'USER_MODE' | 'SYSTEM_MODE';
export type DmlSharingMode = 'with sharing' | 'inherited sharing' | 'without sharing';
export type DmlGovernorRisk = 'Safe' | 'Warning' | 'Limit Exceeded';

export interface DmlChunkConfig {
  className: string;
  sobjectType: string;
  operation: DmlChunkOperation;
  totalRecords: number;
  chunkSize: number;
  txExecutionMode: DmlTxExecutionMode;
  allOrNone: boolean;
  accessLevel: DmlAccessLevel;
  sharingMode: DmlSharingMode;
  externalIdField?: string;
}

export interface DmlChunkPlanAnalysis {
  effectiveChunkSize: number;
  totalChunks: number;
  transactionsRequired: number;
  rowsPerTx: number;
  dmlStatementsPerTx: number;
  dmlRowLimit: number;
  dmlStatementLimit: number;
  dmlRowUtilizationPercent: number;
  dmlStmtUtilizationPercent: number;
  estimatedCpuPerTxMs: number;
  risk: DmlGovernorRisk;
  warnings: string[];
  recommendedChunkSize: number;
  recommendedMode: DmlTxExecutionMode;
}

export const SALESFORCE_DML_ROW_LIMIT = 10000;
export const SALESFORCE_DML_STMT_LIMIT = 150;
export const SALESFORCE_BATCH_MAX_SCOPE = 2000;

export const DEFAULT_DML_CHUNK_CONFIG: DmlChunkConfig = {
  className: 'DmlBatchChunker',
  sobjectType: 'Account',
  operation: 'update',
  totalRecords: 25000,
  chunkSize: 200,
  txExecutionMode: 'synchronous',
  allOrNone: false,
  accessLevel: 'USER_MODE',
  sharingMode: 'with sharing',
  externalIdField: 'External_Id__c',
};

function sanitizeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, '').trim();
  if (!cleaned || !/^[A-Za-z]/.test(cleaned)) return fallback;
  return cleaned;
}

export function analyzeDmlChunkPlan(config: DmlChunkConfig): DmlChunkPlanAnalysis {
  const totalRecords = Math.max(0, Math.round(config.totalRecords || 0));
  const rawChunk = Math.max(1, Math.round(config.chunkSize || 200));
  const warnings: string[] = [];

  let effectiveChunkSize = rawChunk;
  if (config.txExecutionMode === 'batch-apex' && rawChunk > SALESFORCE_BATCH_MAX_SCOPE) {
    effectiveChunkSize = SALESFORCE_BATCH_MAX_SCOPE;
    warnings.push(
      `Database.executeBatch caps scope size at ${SALESFORCE_BATCH_MAX_SCOPE} records; chunk size clamped from ${rawChunk} to ${SALESFORCE_BATCH_MAX_SCOPE}.`
    );
  } else if (rawChunk > SALESFORCE_DML_ROW_LIMIT) {
    effectiveChunkSize = SALESFORCE_DML_ROW_LIMIT;
    warnings.push(
      `A single DML call cannot exceed ${SALESFORCE_DML_ROW_LIMIT.toLocaleString()} rows; chunk size clamped to ${SALESFORCE_DML_ROW_LIMIT.toLocaleString()}.`
    );
  }

  const totalChunks = totalRecords === 0 ? 0 : Math.ceil(totalRecords / effectiveChunkSize);

  let transactionsRequired = totalChunks === 0 ? 0 : 1;
  let rowsPerTx = totalRecords;
  let dmlStatementsPerTx = totalChunks;

  if (config.txExecutionMode === 'queueable-chain') {
    transactionsRequired = totalChunks;
    rowsPerTx = totalRecords === 0 ? 0 : Math.min(totalRecords, effectiveChunkSize);
    dmlStatementsPerTx = totalChunks === 0 ? 0 : 1;
  } else if (config.txExecutionMode === 'batch-apex') {
    transactionsRequired = totalChunks;
    rowsPerTx = totalRecords === 0 ? 0 : Math.min(totalRecords, effectiveChunkSize);
    dmlStatementsPerTx = totalChunks === 0 ? 0 : 1;
  }

  const dmlRowUtilizationPercent = Math.round((rowsPerTx / SALESFORCE_DML_ROW_LIMIT) * 100);
  const dmlStmtUtilizationPercent = Math.round(
    (dmlStatementsPerTx / SALESFORCE_DML_STMT_LIMIT) * 100
  );
  const estimatedCpuPerTxMs = Math.round(18 + rowsPerTx * 0.42 + dmlStatementsPerTx * 4.5);

  if (config.txExecutionMode === 'synchronous') {
    if (rowsPerTx > SALESFORCE_DML_ROW_LIMIT) {
      warnings.push(
        `Total synchronous DML rows (${rowsPerTx.toLocaleString()}) exceed the 10,000 DML rows/transaction governor limit. Switch to Queueable Chain or Batch Apex.`
      );
    }
    if (dmlStatementsPerTx > SALESFORCE_DML_STMT_LIMIT) {
      warnings.push(
        `${dmlStatementsPerTx} chunks in one synchronous transaction exceed the 150 DML statements/transaction limit. Increase chunk size or use async chaining.`
      );
    }
  }

  if (estimatedCpuPerTxMs > 8500) {
    warnings.push(
      `Estimated CPU time (~${estimatedCpuPerTxMs.toLocaleString()}ms/tx) approaches the 10,000ms synchronous Apex CPU limit.`
    );
  }

  if (config.operation === 'upsert' && !config.externalIdField?.trim()) {
    warnings.push('Upsert operations require an External ID field API name (e.g. External_Id__c).');
  }

  const isExceeded =
    rowsPerTx > SALESFORCE_DML_ROW_LIMIT || dmlStatementsPerTx > SALESFORCE_DML_STMT_LIMIT;
  const isWarning =
    !isExceeded &&
    (warnings.length > 0 || dmlRowUtilizationPercent >= 75 || dmlStmtUtilizationPercent >= 75);

  const risk: DmlGovernorRisk = isExceeded
    ? 'Limit Exceeded'
    : isWarning
      ? 'Warning'
      : 'Safe';

  // Compute recommended safe chunk size & execution mode
  const recommendedMode: DmlTxExecutionMode =
    totalRecords > SALESFORCE_DML_ROW_LIMIT
      ? config.txExecutionMode === 'batch-apex'
        ? 'batch-apex'
        : 'queueable-chain'
      : config.txExecutionMode;

  let recommendedChunkSize = 200;
  if (recommendedMode === 'synchronous' && totalRecords > 0) {
    // Ensure <= 100 DML statements (2/3 of 150 limit) in single sync transaction
    const minChunkForStmtBudget = Math.ceil(totalRecords / 100);
    recommendedChunkSize = Math.min(
      SALESFORCE_DML_ROW_LIMIT,
      Math.max(200, Math.ceil(minChunkForStmtBudget / 100) * 100)
    );
  } else if (recommendedMode === 'queueable-chain') {
    recommendedChunkSize = totalRecords > 50000 ? 1000 : 200;
  } else if (recommendedMode === 'batch-apex') {
    recommendedChunkSize = totalRecords > 50000 ? 1000 : 200;
  }

  return {
    effectiveChunkSize,
    totalChunks,
    transactionsRequired,
    rowsPerTx,
    dmlStatementsPerTx,
    dmlRowLimit: SALESFORCE_DML_ROW_LIMIT,
    dmlStatementLimit: SALESFORCE_DML_STMT_LIMIT,
    dmlRowUtilizationPercent,
    dmlStmtUtilizationPercent,
    estimatedCpuPerTxMs,
    risk,
    warnings,
    recommendedChunkSize,
    recommendedMode,
  };
}

export function recommendSafeDmlChunkConfig(config: DmlChunkConfig): DmlChunkConfig {
  const plan = analyzeDmlChunkPlan(config);
  return {
    ...config,
    txExecutionMode: plan.recommendedMode,
    chunkSize: plan.recommendedChunkSize,
  };
}

function buildDatabaseCallStatement(
  config: DmlChunkConfig,
  listVarName: string,
  resultVarName: string
): { resultType: string; callStatement: string } {
  const accessEnum = `AccessLevel.${config.accessLevel}`;
  const allOrNoneLiteral = config.allOrNone ? 'true' : 'false';
  const extField = sanitizeIdentifier(config.externalIdField || 'External_Id__c', 'External_Id__c');

  switch (config.operation) {
    case 'insert':
      return {
        resultType: 'Database.SaveResult',
        callStatement: `Database.SaveResult[] ${resultVarName} = Database.insert(${listVarName}, ${allOrNoneLiteral}, ${accessEnum});`,
      };
    case 'update':
      return {
        resultType: 'Database.SaveResult',
        callStatement: `Database.SaveResult[] ${resultVarName} = Database.update(${listVarName}, ${allOrNoneLiteral}, ${accessEnum});`,
      };
    case 'upsert':
      return {
        resultType: 'Database.UpsertResult',
        callStatement: `Database.UpsertResult[] ${resultVarName} = Database.upsert(${listVarName}, ${config.sobjectType}.${extField}, ${allOrNoneLiteral}, ${accessEnum});`,
      };
    case 'delete':
      return {
        resultType: 'Database.DeleteResult',
        callStatement: `Database.DeleteResult[] ${resultVarName} = Database.delete(${listVarName}, ${allOrNoneLiteral}, ${accessEnum});`,
      };
  }
}

export function generateDmlChunkingApex(config: DmlChunkConfig): string {
  const className = sanitizeIdentifier(config.className, 'DmlBatchChunker');
  const sobjectType = sanitizeIdentifier(config.sobjectType, 'Account');
  const plan = analyzeDmlChunkPlan(config);
  const safeChunkSize = plan.effectiveChunkSize;
  const { resultType, callStatement } = buildDatabaseCallStatement(
    { ...config, sobjectType },
    'chunk',
    'results'
  );

  const errorLoopBlock = `        for (Integer idx = 0; idx < results.size(); idx++) {
            if (results[idx].isSuccess()) {
                summary.succeededCount++;
            } else {
                summary.failedCount++;
                for (Database.Error err : results[idx].getErrors()) {
                    summary.errors.add(
                        'Chunk #' + chunkNumber + ' [' + results[idx].getId() + ']: ' + err.getStatusCode() + ' - ' + err.getMessage()
                    );
                }
            }
        }`;

  const resultCollectorHelper = `    public class ChunkExecutionSummary {
        public Integer totalProcessed = 0;
        public Integer chunksExecuted = 0;
        public Integer succeededCount = 0;
        public Integer failedCount = 0;
        public List<String> errors = new List<String>();
    }

    public static List<List<${sobjectType}>> partitionRecords(List<${sobjectType}> records, Integer chunkSize) {
        List<List<${sobjectType}>> chunks = new List<List<${sobjectType}>>();
        if (records == null || records.isEmpty()) {
            return chunks;
        }
        Integer safeSize = Math.max(1, Math.min(${SALESFORCE_DML_ROW_LIMIT}, chunkSize == null ? ${safeChunkSize} : chunkSize));
        List<${sobjectType}> currentBatch = new List<${sobjectType}>();
        for (${sobjectType} rec : records) {
            currentBatch.add(rec);
            if (currentBatch.size() == safeSize) {
                chunks.add(currentBatch);
                currentBatch = new List<${sobjectType}>();
            }
        }
        if (!currentBatch.isEmpty()) {
            chunks.add(currentBatch);
        }
        return chunks;
    }`;

  if (config.txExecutionMode === 'queueable-chain') {
    return `public ${config.sharingMode} class ${className} implements Queueable {
    public static final Integer DEFAULT_CHUNK_SIZE = ${safeChunkSize};

    private final List<${sobjectType}> remainingRecords;
    private final Integer chunkSize;
    private final Integer chunkNumber;

    public ${className}(List<${sobjectType}> records) {
        this(records, DEFAULT_CHUNK_SIZE, 1);
    }

    private ${className}(List<${sobjectType}> records, Integer chunkSize, Integer chunkNumber) {
        this.remainingRecords = records == null ? new List<${sobjectType}>() : new List<${sobjectType}>(records);
        this.chunkSize = Math.max(1, Math.min(${SALESFORCE_DML_ROW_LIMIT}, chunkSize == null ? DEFAULT_CHUNK_SIZE : chunkSize));
        this.chunkNumber = chunkNumber;
    }

    public void execute(QueueableContext context) {
        if (remainingRecords.isEmpty()) {
            return;
        }

        Integer endIndex = Math.min(remainingRecords.size(), chunkSize);
        List<${sobjectType}> chunk = new List<${sobjectType}>();
        List<${sobjectType}> nextRecords = new List<${sobjectType}>();

        for (Integer i = 0; i < remainingRecords.size(); i++) {
            if (i < endIndex) {
                chunk.add(remainingRecords[i]);
            } else {
                nextRecords.add(remainingRecords[i]);
            }
        }

        ChunkExecutionSummary summary = executeChunk(chunk, chunkNumber);
        if (!nextRecords.isEmpty() && Limits.getQueueableJobs() < Limits.getLimitQueueableJobs() && !Test.isRunningTest()) {
            System.enqueueJob(new ${className}(nextRecords, chunkSize, chunkNumber + 1));
        }
    }

    public static ChunkExecutionSummary executeChunk(List<${sobjectType}> chunk, Integer chunkNumber) {
        ChunkExecutionSummary summary = new ChunkExecutionSummary();
        if (chunk == null || chunk.isEmpty()) {
            return summary;
        }
        ${callStatement}
        summary.totalProcessed = chunk.size();
        summary.chunksExecuted = 1;
${errorLoopBlock}
        return summary;
    }

${resultCollectorHelper}
}`;
  }

  if (config.txExecutionMode === 'batch-apex') {
    const batchScope = Math.min(SALESFORCE_BATCH_MAX_SCOPE, safeChunkSize);
    return `public ${config.sharingMode} class ${className} implements Database.Batchable<${sobjectType}>, Database.Stateful {
    public static final Integer DEFAULT_BATCH_SCOPE = ${batchScope};

    private final List<${sobjectType}> sourceRecords;
    private final ChunkExecutionSummary summary = new ChunkExecutionSummary();

    public ${className}(List<${sobjectType}> records) {
        this.sourceRecords = records == null ? new List<${sobjectType}>() : new List<${sobjectType}>(records);
    }

    public static Id runChunked(List<${sobjectType}> records, Integer scopeSize) {
        Integer safeScope = Math.max(1, Math.min(${SALESFORCE_BATCH_MAX_SCOPE}, scopeSize == null ? DEFAULT_BATCH_SCOPE : scopeSize));
        return Database.executeBatch(new ${className}(records), safeScope);
    }

    public Iterable<${sobjectType}> start(Database.BatchableContext bc) {
        return sourceRecords;
    }

    public void execute(Database.BatchableContext bc, List<${sobjectType}> chunk) {
        if (chunk == null || chunk.isEmpty()) {
            return;
        }
        Integer chunkNumber = summary.chunksExecuted + 1;
        ${callStatement}
        summary.chunksExecuted++;
        summary.totalProcessed += chunk.size();
${errorLoopBlock}
    }

    public void finish(Database.BatchableContext bc) {
        // Inspect summary.succeededCount, summary.failedCount, and summary.errors
    }

${resultCollectorHelper}
}`;
  }

  // Default: Synchronous Chunking Utility
  return `public ${config.sharingMode} class ${className} {
    public static final Integer DEFAULT_CHUNK_SIZE = ${safeChunkSize};
    public static final Integer MAX_TX_DML_ROWS = ${SALESFORCE_DML_ROW_LIMIT};

    public static ChunkExecutionSummary executeInChunks(List<${sobjectType}> records, Integer chunkSize) {
        ChunkExecutionSummary summary = new ChunkExecutionSummary();
        if (records == null || records.isEmpty()) {
            return summary;
        }

        List<List<${sobjectType}>> chunks = partitionRecords(records, chunkSize);
        Integer chunkNumber = 0;
        for (List<${sobjectType}> chunk : chunks) {
            // Guard against 10,000 DML rows and 150 DML statement governor limits
            if (Limits.getDmlStatements() >= Limits.getLimitDmlStatements() ||
                Limits.getDmlRows() + chunk.size() > Limits.getLimitDmlRows()) {
                summary.errors.add('Governor limit headroom exhausted before chunk #' + (chunkNumber + 1) + '. Delegate remainder to Queueable/Batch Apex.');
                break;
            }
            chunkNumber++;
            ${callStatement}
            summary.chunksExecuted++;
            summary.totalProcessed += chunk.size();
${errorLoopBlock}
        }
        return summary;
    }

${resultCollectorHelper}
}`;
}

export function generateDmlChunkingTestApex(config: DmlChunkConfig): string {
  const className = sanitizeIdentifier(config.className, 'DmlBatchChunker');
  const sobjectType = sanitizeIdentifier(config.sobjectType, 'Account');
  const testClassName = `${className}Test`;
  const testChunkSize = Math.min(200, Math.max(25, Math.round(config.chunkSize || 100)));

  const buildRecordsBlock =
    sobjectType === 'Account'
      ? `List<Account> records = new List<Account>();
        for (Integer i = 0; i < 250; i++) {
            records.add(new Account(Name = 'Chunked Account ' + i));
        }`
      : `List<${sobjectType}> records = new List<${sobjectType}>();
        for (Integer i = 0; i < 250; i++) {
            records.add(new ${sobjectType}());
        }`;

  if (config.txExecutionMode === 'batch-apex') {
    return `@isTest
private class ${testClassName} {
    @isTest
    static void testBatchChunkExecutionWithinGovernorLimits() {
        ${buildRecordsBlock}

        Test.startTest();
        Id jobId = ${className}.runChunked(records, ${Math.min(200, testChunkSize)});
        Test.stopTest();

        Assert.isNotNull(jobId, 'Expected Batchable job ID to be queued');
    }
}`;
  }

  if (config.txExecutionMode === 'queueable-chain') {
    return `@isTest
private class ${testClassName} {
    @isTest
    static void testQueueableChunkExecutionWithinGovernorLimits() {
        ${buildRecordsBlock}

        Test.startTest();
        System.enqueueJob(new ${className}(records));
        Test.stopTest();

        List<List<${sobjectType}>> parts = ${className}.partitionRecords(records, ${testChunkSize});
        Assert.isTrue(parts.size() >= 2, 'Expected records to split into multiple safe chunks');
    }
}`;
  }

  return `@isTest
private class ${testClassName} {
    @isTest
    static void testSynchronousChunkPartitioningAndExecution() {
        ${buildRecordsBlock}

        List<List<${sobjectType}>> partitions = ${className}.partitionRecords(records, ${testChunkSize});
        Assert.isTrue(partitions.size() >= 2, 'Expected records to partition into multiple batches');

        Test.startTest();
        ${className}.ChunkExecutionSummary summary = ${className}.executeInChunks(records, ${testChunkSize});
        Test.stopTest();

        Assert.areEqual(partitions.size(), summary.chunksExecuted, 'All chunks should execute within DML limits');
    }
}`;
}
