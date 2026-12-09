import { uniqueSuffix } from '@shared/unique';

export interface TaskPayload {
  readonly title: string;
  readonly updatedTitle: string;
  readonly description: string;
  readonly comment: string;
  readonly subtaskTitle: string;
}

export class TaskBuilder {
  static standard(prefix = 'Task'): TaskPayload {
    const tag = uniqueSuffix(prefix);
    return {
      title: `QE ${tag}`,
      updatedTitle: `QE ${tag} Updated`,
      description: `Detailed notes for ${tag}`,
      comment: `Verification comment for ${tag}`,
      subtaskTitle: `Subtask for ${tag}`,
    };
  }

  static emptyTitle(): { readonly title: string } {
    return { title: '' };
  }

  static priorities(): { readonly high: string; readonly urgent: string; readonly low: string } {
    return {
      low: 'Low',
      high: 'High',
      urgent: 'Urgent',
    };
  }

  static kanbanBucket(prefix = 'Bucket'): { readonly title: string; readonly renamed: string } {
    const tag = uniqueSuffix(prefix);
    return {
      title: `Stage ${tag}`,
      renamed: `Stage ${tag} Done`,
    };
  }
}
