import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { syncNotionContent, type NotionSyncResult } from './notion-sync';
import { resolveSyncEnvironment } from './sync-environment';

export type NotionSyncWorkflowParams = {
  reason?: string;
};

const batchInterval = '10 seconds' as const;
const batchStepConfig = {
  retries: {
    limit: 3,
    delay: '30 seconds' as const,
    backoff: 'exponential' as const,
  },
  timeout: '5 minutes' as const,
};

export class NotionContentSyncWorkflow extends WorkflowEntrypoint<Env, NotionSyncWorkflowParams> {
  async run(_event: WorkflowEvent<NotionSyncWorkflowParams>, step: WorkflowStep) {
    let batchNumber = 1;
    let result = await this.runBatch(step, batchNumber);

    while (!result.complete) {
      await step.sleep(`等待下一批 Notion 同步 ${batchNumber + 1}`, batchInterval);
      batchNumber += 1;
      result = await this.runBatch(step, batchNumber);
    }

    return result;
  }

  private runBatch(step: WorkflowStep, batchNumber: number): Promise<NotionSyncResult> {
    return step.do(`同步 Notion 第 ${batchNumber} 批`, batchStepConfig, async () => {
      return syncNotionContent(resolveSyncEnvironment(this.env));
    });
  }
}
