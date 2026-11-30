import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));

export async function withSyntheticBuild(run) {
  const temporary = await mkdtemp(join(tmpdir(), 'guide-firebase-chrome-'));
  try {
    for (const name of ['build.mjs', 'public', 'src']) {
      await cp(join(project, name), join(temporary, name), { recursive: true });
    }
    await symlink(join(project, 'node_modules'), join(temporary, 'node_modules'));
    await writeFile(join(temporary, 'firebase.local.json'), JSON.stringify({
      apiKey: 'synthetic-api-key', appId: '1:123456:web:synthetic',
      projectId: 'synthetic-project', cloudModel: 'synthetic-model'
    }));
    execFileSync(process.execPath, ['build.mjs'], {
      cwd: temporary, env: { ...process.env, GUIDE_FIREBASE_DEBUG: '1' }
    });
    return await run(join(temporary, 'dist-debug'));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
