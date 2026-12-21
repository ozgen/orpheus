import { acquireWindowOwnership } from '../../../src/storage/windowOwnership.ts';

try {
  const owner = await acquireWindowOwnership(process.argv[2]);
  owner?.ref();
  process.send!({ owned: !!owner });
  if (!owner) process.disconnect();
} catch (error) {
  process.send!({ error: String(error) });
  process.disconnect();
}
