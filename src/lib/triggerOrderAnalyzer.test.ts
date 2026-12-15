import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_APEX_FILES } from './apexSeeds';
import {
  TRIGGER_RECURSION_SAMPLE_FILES,
  buildTriggerExecutionGraph,
  parseTriggerFile,
} from './triggerOrderAnalyzer';

test('maps OpportunityDiscountTrigger contexts and handler call on seed workspace', () => {
  const graph = buildTriggerExecutionGraph(SEED_APEX_FILES);

  assert.equal(graph.triggers.length, 1);
  const oppTrigger = graph.triggers[0];
  assert.equal(oppTrigger.triggerName, 'OpportunityDiscountTrigger');
  assert.equal(oppTrigger.sobject, 'Opportunity');
  assert.deepEqual(oppTrigger.declaredContexts, ['before insert', 'before update']);

  assert.ok(
    graph.edges.some(
      (e) =>
        e.fromId === 'ctx:before insert' &&
        e.toId === 'trig:OpportunityDiscountTrigger'
    )
  );
  assert.ok(
    graph.edges.some(
      (e) =>
        e.fromId === 'trig:OpportunityDiscountTrigger' &&
        e.toId === 'handler:OpportunityDiscountHandler.applyPartnerTiers'
    )
  );
  assert.equal(graph.recursiveChains.length, 0);
});

test('detects Before/After Insert, Update, Delete contexts and cross-object recursive cycles', () => {
  const combined = [...SEED_APEX_FILES, ...TRIGGER_RECURSION_SAMPLE_FILES];
  const graph = buildTriggerExecutionGraph(combined);

  assert.ok(graph.activeContexts.includes('before insert'));
  assert.ok(graph.activeContexts.includes('after insert'));
  assert.ok(graph.activeContexts.includes('after update'));
  assert.ok(graph.activeContexts.includes('before delete'));
  assert.ok(graph.activeContexts.includes('after delete'));

  assert.ok(graph.recursiveChains.length >= 2);
  const oppToAccount = graph.recursiveChains.find(
    (c) =>
      c.originTriggerName === 'OpportunityCascadeTrigger' &&
      c.targetTriggerName === 'AccountRollupTrigger'
  );
  assert.ok(oppToAccount, 'Expected recursive chain OpportunityCascadeTrigger -> AccountRollupTrigger');
  assert.equal(oppToAccount.kind, 'cross-object-cycle');
  assert.equal(oppToAccount.dmlOperation, 'update');
  assert.equal(oppToAccount.hasRecursionGuard, false);

  const accountToOpp = graph.recursiveChains.find(
    (c) =>
      c.originTriggerName === 'AccountRollupTrigger' &&
      c.targetTriggerName === 'OpportunityCascadeTrigger'
  );
  assert.ok(accountToOpp, 'Expected return recursive chain AccountRollupTrigger -> OpportunityCascadeTrigger');
  assert.equal(accountToOpp.hasRecursionGuard, true);
  assert.equal(accountToOpp.severity, 'guarded');
});

test('detects unguarded self-recursion when after update performs DML on same SObject', () => {
  const selfRecursiveTrigger = parseTriggerFile({
    id: 'self-trig',
    name: 'CaseSelfTrigger.trigger',
    kind: 'trigger',
    apiVersion: '62.0',
    updatedAt: '',
    code: `trigger CaseSelfTrigger on Case (after update) {
      Case c = Trigger.new[0];
      update c;
    }`,
  });

  assert.ok(selfRecursiveTrigger);
  assert.equal(selfRecursiveTrigger.inlineDml.length, 1);
  assert.equal(selfRecursiveTrigger.inlineDml[0].targetSObject, 'Case');

  const graph = buildTriggerExecutionGraph([
    {
      id: 'self-trig',
      name: 'CaseSelfTrigger.trigger',
      kind: 'trigger',
      apiVersion: '62.0',
      updatedAt: '',
      code: `trigger CaseSelfTrigger on Case (after update) {
        Case c = Trigger.new[0];
        update c;
      }`,
    },
  ]);

  assert.equal(graph.recursiveChains.length, 1);
  assert.equal(graph.recursiveChains[0].kind, 'self-recursion');
  assert.equal(graph.recursiveChains[0].severity, 'unguarded');
});
