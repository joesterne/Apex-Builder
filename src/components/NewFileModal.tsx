import { useState } from 'react';
import { X } from 'lucide-react';
import { validateApexIdentifier } from '../lib/apexFormatter';
import type { ApexFile, ApexFileKind } from '../lib/apexTypes';

interface NewFileModalProps {
  isOpen: boolean;
  existingFiles: ApexFile[];
  onClose: () => void;
  onCreate: (file: ApexFile) => void;
}

export function NewFileModal({ isOpen, existingFiles, onClose, onCreate }: NewFileModalProps) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ApexFileKind>('class');
  const [sobject, setSobject] = useState('Account');
  const [apiVersion, setApiVersion] = useState('62.0');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateApexIdentifier(name);
    if (!validation.valid) {
      setError(validation.error || 'Invalid identifier.');
      return;
    }

    const baseName = name.replace(/\.(cls|trigger)$/i, '').trim();
    const ext = kind === 'trigger' ? '.trigger' : '.cls';
    const fullName = `${baseName}${ext}`;

    if (existingFiles.some((f) => f.name.toLowerCase() === fullName.toLowerCase())) {
      setError(`A file named "${fullName}" already exists in the workspace.`);
      return;
    }

    let template = '';
    if (kind === 'class') {
      template = `public with sharing class ${baseName} {\n    public static void execute() {\n        // TODO: Implement business logic\n    }\n}`;
    } else if (kind === 'trigger') {
      template = `trigger ${baseName} on ${sobject} (before insert, before update) {\n    // Delegate trigger events to a dedicated handler class\n}`;
    } else {
      template = `@isTest\nprivate class ${baseName} {\n    @testSetup\n    static void setupTestData() {\n        // Insert test fixtures\n    }\n\n    @isTest\n    static void testBehavior() {\n        Test.startTest();\n        // Invoke target logic\n        Test.stopTest();\n\n        Assert.isTrue(true, 'Replace with specific assertion');\n    }\n}`;
    }

    const newFile: ApexFile = {
      id: `${baseName.toLowerCase()}-${Date.now()}`,
      name: fullName,
      kind,
      apiVersion,
      code: template,
      updatedAt: new Date().toISOString(),
    };

    onCreate(newFile);
    setName('');
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-apex-file-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-lg">
        <div className="flex items-center justify-between mb-4">
          <h2
            id="new-apex-file-title"
            className="font-display text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            New Apex Metadata File
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new file dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="apex-file-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Apex Identifier Name
            </label>
            <input
              id="apex-file-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder={kind === 'trigger' ? 'CaseEscalationTrigger' : kind === 'test' ? 'LeadServiceTest' : 'LeadService'}
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="apex-file-kind"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Metadata Type
              </label>
              <select
                id="apex-file-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as ApexFileKind)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                <option value="class">Apex Class (.cls)</option>
                <option value="trigger">Apex Trigger (.trigger)</option>
                <option value="test">Test Class (@isTest)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="apex-api-version"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                API Version
              </label>
              <select
                id="apex-api-version"
                value={apiVersion}
                onChange={(e) => setApiVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                <option value="63.0">63.0</option>
                <option value="62.0">62.0</option>
                <option value="61.0">61.0</option>
                <option value="60.0">60.0</option>
              </select>
            </div>
          </div>

          {kind === 'trigger' && (
            <div>
              <label
                htmlFor="apex-trigger-sobject"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Target SObject
              </label>
              <input
                id="apex-trigger-sobject"
                type="text"
                value={sobject}
                onChange={(e) => setSobject(e.target.value)}
                placeholder="Opportunity"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
            >
              Create File
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
