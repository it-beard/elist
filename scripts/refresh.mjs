// Незалежныя абнаўленні. Збой, таймаўт ці пашкоджаны вынік аднаго скрыпта не чапаюць суседнія спісы.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, DATA_DIR, readJson, runMain, writeSourceError } from './common.mjs';
import { validateList, metaName, sets } from './validate-data.mjs';

export async function refresh(kind) {
  if (!sets.includes(kind)) throw new Error('Невядомая крыніца');
  const file = path.join(DATA_DIR, kind + '.json'), meta = path.join(DATA_DIR, metaName(kind));
  const rows = await fs.readFile(file), before = await fs.readFile(meta);
  validateList(kind, JSON.parse(rows), JSON.parse(before));
  const minutes = { persons: 25, materials: 20, formations: 6, wanted: 5, terror: 7 };
  const script = kind === 'materials' ? 'update.mjs' : 'update-' + kind + '.mjs';
  const ok = await new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', script)], {
      stdio: 'inherit', timeout: minutes[kind] * 60_000, killSignal: 'SIGKILL',
    });
    child.on('error', () => resolve(false));
    child.on('close', code => resolve(code === 0));
  });
  let result;
  try {
    result = await readJson(meta);
    validateList(kind, await readJson(file), result);
    if (ok && result.checkedAt !== JSON.parse(before).checkedAt) return true;
  } catch { /* аднавіць правераную версію */ }
  await fs.writeFile(file, rows);
  await fs.writeFile(meta, before);
  const reason = result?.checkedAt !== JSON.parse(before).checkedAt && result?.sourceError;
  await writeSourceError(meta, reason || 'Праверка не завяршылася або файл не прайшоў праверку');
  console.warn('::warning::' + kind + ' — адноўлена папярэдняя версія пасля збою');
  return false;
}

runMain(import.meta.url, async () => {
  const results = await Promise.all(process.argv.slice(2).map(refresh));
  if (results.includes(false) && process.env.GITHUB_OUTPUT) {
    await fs.appendFile(process.env.GITHUB_OUTPUT, 'failed=true\n');
  }
});
