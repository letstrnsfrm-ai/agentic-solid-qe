import { uniqueSuffix } from '@shared/unique';

export class SettingsBuilder {
  static profileUpdate(): { readonly displayName: string; readonly originalName: string } {
    return {
      displayName: `QA Admin ${uniqueSuffix('pf')}`,
      originalName: '',
    };
  }

  static wrongPasswordUpdate(): { readonly currentPassword: string; readonly newPassword: string } {
    const tag = uniqueSuffix('pw');
    return {
      currentPassword: `InvalidCurr!${tag}`,
      newPassword: `ValidNewPass!${tag}9A`,
    };
  }

  static apiToken(): { readonly title: string } {
    return {
      title: `QE-Token-${uniqueSuffix('tok')}`,
    };
  }
}
