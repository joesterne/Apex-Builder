import test from 'node:test';
import assert from 'node:assert/strict';
import { parseApexAst, walkApexAst } from './apexAst';
import {
  DEFAULT_CUSTOM_AST_RULES,
  evaluateCustomAstRulesOnFile,
} from './customLinterRules';
import type { ApexAstNode, ApexFile, CustomAstRule } from './apexTypes';

const SAMPLE_SERVICE: ApexFile = {
  id: 'order-service',
  name: 'OrderProcessingService.cls',
  kind: 'class',
  apiVersion: '62.0',
  updatedAt: '2026-12-14T17:00:00Z',
  code: `public with sharing class OrderProcessingService {
    public static void processOrder(Id orderId, String mode, Boolean notify, Decimal cap, String region) {
        System.debug('Starting order processing');
        try {
            List<Account> accs = [SELECT Id, Name FROM Account WHERE Id != null];
            for (Account a : accs) {
                System.enqueueJob(new AccountJob(a.Id));
            }
        } catch (Exception ex) {
        }
    }
}`,
};

test('parses Apex source into hierarchical AST nodes with line spans and properties', () => {
  const ast = parseApexAst(SAMPLE_SERVICE);
  assert.equal(ast.type, 'CompilationUnit');

  const collected: Array<{ node: ApexAstNode; ancestors: ApexAstNode[] }> = [];
  walkApexAst(ast, (node, ancestors) => {
    collected.push({ node, ancestors });
  });

  const classNode = collected.find((c) => c.node.type === 'ClassDeclaration')?.node;
  assert.ok(classNode);
  assert.equal(classNode.properties.name, 'OrderProcessingService');
  assert.equal(classNode.properties.sharingMode, 'with sharing');

  const methodNode = collected.find((c) => c.node.type === 'MethodDeclaration')?.node;
  assert.ok(methodNode);
  assert.equal(methodNode.properties.name, 'processOrder');
  assert.equal(methodNode.properties.paramCount, 5);

  const catchNode = collected.find((c) => c.node.type === 'CatchBlock')?.node;
  assert.ok(catchNode);
  assert.equal(catchNode.properties.isEmptyBlock, true);

  const enqueueEntry = collected.find(
    (c) =>
      c.node.type === 'MethodCallExpression' && c.node.properties.methodName === 'enqueueJob'
  );
  assert.ok(enqueueEntry);
  assert.ok(enqueueEntry.ancestors.some((a) => a.type === 'ForStatement'));
});

test('evaluates default custom AST rules for System.debug, empty catch, and parameter count', () => {
  const diags = evaluateCustomAstRulesOnFile(SAMPLE_SERVICE, DEFAULT_CUSTOM_AST_RULES);

  assert.ok(diags.some((d) => d.ruleId === 'ORG-STD-001' && d.line === 3));
  assert.ok(diags.some((d) => d.ruleId === 'ORG-STD-002' && d.line === 9));
  assert.ok(diags.some((d) => d.ruleId === 'ORG-STD-003' && d.line === 2));
});

test('evaluates custom ancestor-constrained AST rules accurately', () => {
  const loopEnqueueRule: CustomAstRule = {
    id: 'custom-enq',
    ruleId: 'TEAM-ASYNC-001',
    name: 'No Queueable Inside For Loop',
    description: 'Blocks System.enqueueJob inside ForStatement nodes.',
    enabled: true,
    severity: 'error',
    scope: 'non-test',
    targetNodeType: 'MethodCallExpression',
    matchMode: 'all',
    ancestorRequirement: 'ForStatement',
    predicates: [
      { id: 'p1', field: 'qualifier', operator: 'equals', value: 'System' },
      { id: 'p2', field: 'methodName', operator: 'equals', value: 'enqueueJob' },
    ],
    suggestion: 'Batch IDs and enqueue once outside the loop.',
  };

  const diags = evaluateCustomAstRulesOnFile(SAMPLE_SERVICE, [loopEnqueueRule]);
  assert.equal(diags.length, 1);
  assert.equal(diags[0].ruleId, 'TEAM-ASYNC-001');
  assert.equal(diags[0].line, 7);
});

test('evaluates regex and boolean predicates on SoqlExpression nodes', () => {
  const soqlWithoutLimitRule: CustomAstRule = {
    id: 'custom-soql',
    ruleId: 'TEAM-SOQL-002',
    name: 'SOQL Account Queries Must Specify LIMIT',
    description: 'Flags SOQL on Account omitting LIMIT.',
    enabled: true,
    severity: 'warning',
    scope: 'non-test',
    targetNodeType: 'SoqlExpression',
    matchMode: 'all',
    ancestorRequirement: 'none',
    predicates: [
      { id: 'p1', field: 'sobject', operator: 'matches_regex', value: '^(Account|Contact)$' },
      { id: 'p2', field: 'hasLimit', operator: 'is_false', value: 'false' },
    ],
    suggestion: 'Add LIMIT 200 or appropriate cap.',
  };

  const diags = evaluateCustomAstRulesOnFile(SAMPLE_SERVICE, [soqlWithoutLimitRule]);
  assert.equal(diags.length, 1);
  assert.equal(diags[0].line, 5);
});
