import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const { folders, videosDir } = createRequire(import.meta.url)('../desktop/core/folders.js');
const sahte = (yollar) => ({ getPath: (ad) => { if (!yollar[ad]) throw new Error(`Failed to get '${ad}' path`); return yollar[ad]; } });

test('bulunamayan klasör listeden çıkarılır', () => {
  assert.deepEqual(folders(sahte({ downloads: '/i', desktop: '/m' }), ['downloads', 'documents', 'desktop']), ['/i', '/m']);
});

test('Videolar klasörü yoksa yedek yol kullanılır', () => {
  assert.equal(videosDir(sahte({ videos: '/v', home: '/ev' })), path.join('/v', 'TrendAvci'));
  assert.equal(videosDir(sahte({ home: '/ev' })), path.join('/ev', 'Videos', 'TrendAvci'));
  assert.equal(videosDir(sahte({ userData: '/veri' })), path.join('/veri', 'Videos', 'TrendAvci'));
});
