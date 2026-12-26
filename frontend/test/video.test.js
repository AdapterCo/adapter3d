// Links de vídeo aceitos na página do produto.
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { parseVideo } from '../src/utils/video.js';

const { isVideoUrl } = createRequire(import.meta.url)('../../backend/utils/productPage.js');

const GOOD = [
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'YouTube', false],
  ['https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ', 'YouTube', false],
  ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'YouTube', false],
  ['https://youtube.com/shorts/dQw4w9WgXcQ?feature=share', 'YouTube', true],
  ['https://www.instagram.com/reel/C1abcDEfg12/?igsh=x', 'Instagram', true],
  ['https://www.instagram.com/loja.x/p/C1abcDEfg12/', 'Instagram', true]
];
const BAD = ['', 'oi', 'javascript:alert(1)', 'https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/@canal', 'https://www.instagram.com/loja/', 'https://vimeo.com/123456'];

test('vídeo: painel e servidor aceitam os mesmos links', () => {
  for (const [url, provider, vertical] of GOOD) {
    const v = parseVideo(url);
    assert.equal(v?.provider, provider, url);
    assert.equal(v.vertical, vertical, url);
    assert.match(v.embed, /^https:\/\/www\.(youtube-nocookie|instagram)\.com\//);
    assert.ok(isVideoUrl(url), url);
  }
  for (const url of BAD) {
    assert.equal(parseVideo(url), null, url);
    if (url) assert.ok(!isVideoUrl(url), url);
  }
});
