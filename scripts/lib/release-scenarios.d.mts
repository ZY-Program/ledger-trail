export interface ReleaseScenario {
  id: string;
  run(request: (route: string, init?: RequestInit) => Promise<Response>): Promise<void>;
}

export const releaseScenarios: ReleaseScenario[];
export function verifyReleaseScenarios(options: { cwd: string; sandbox: string; browser: import("@playwright/test").Browser }): Promise<string[]>;
