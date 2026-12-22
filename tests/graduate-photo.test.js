// Googleフォトから写真を選ぶ（graduate-photo-code）のテスト。Google への通信はすべて模擬
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');
console.error = console.warn = () => {};

const code = fs.readFileSync(path.join(__dirname, '..', 'graduate-photo-code'), 'utf8');
const PUB = [...code.matchAll(/^function (\w*[^_\W])\(/gm)].map(m => m[1]);
const PROPS = { PHOTOS_CLIENT_ID: 'cid', PHOTOS_CLIENT_SECRET: 'sec' };
const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const res = (status, body, type = 'application/json') => ({
  getResponseCode: () => status, getContentText: () => typeof body === 'string' ? body : JSON.stringify(body),
  getBlob: () => ({ getBytes: () => [...Buffer.from(String(body))], getContentType: () => type }),
});
function world(over = {}, opt = {}) {
  const calls = [];
  const items = [{ id: 'p1', type: 'PHOTO', mediaFile: { baseUrl: 'https://lh3.example/p1', filename: 'a.heic' } }, { id: 'v1', type: 'VIDEO', mediaFile: { baseUrl: 'https://lh3.example/v1', filename: 'b.mp4' } }];
  const e = makeEnv(Object.assign({ props: Object.assign({}, PROPS), fetch: (url, o) => {
    calls.push({ url, o });
    const key = (o.method || 'get') + ' ' + url.replace('https://photospicker.googleapis.com/v1/', '');
    if (over[key]) return over[key];
    if (url === 'https://oauth2.googleapis.com/token') return res(200, { access_token: 'AT', expires_in: 3599, scope: SCOPE });
    if (key === 'post sessions') return res(200, { id: 'S-1', pickerUri: 'https://photos.google.com/picker/S-1', pollingConfig: { pollInterval: '5s', timeoutIn: '1799.5s' }, mediaItemsSet: false });
    if (key === 'get sessions/S-1') return res(200, { id: 'S-1', mediaItemsSet: true });
    if (key === 'delete sessions/S-1') return res(200, '');
    if (key === 'get mediaItems?pageSize=100&sessionId=S-1') return res(200, { mediaItems: items });
    if (url === 'https://lh3.example/p1=w2200-h2200') return res(200, 'JPEG', 'image/jpeg');
    return res(404, 'none');
  } }, opt));
  return Object.assign(e, { calls });
}
const connect = e => { const u = new URL(e.startGraduatePhotoPick(2).authUrl), s = JSON.parse(u.searchParams.get('state')); return { u, s, page: e.graduatePhotoCallback({ parameter: Object.assign({ code: 'CODE' }, s.args) }) }; };

// ---- 公開関数は管理者のみ。Google へは何も送らない ----
assert.deepStrictEqual(PUB, ['startGraduatePhotoPick', 'checkGraduatePhotoPick', 'fetchGraduatePhoto', 'endGraduatePhotoPick', 'graduatePhotoCallback']);
PUB.forEach(fn => assert.match(code, new RegExp('^function ' + fn + '\\([^)]*\\) \\{\\n  requireAdmin_\\(\\);', 'm'), fn));
['', 'other@example.com'].forEach(email => {
  const e = world({}, { email });
  PUB.forEach(fn => assert.throws(() => e[fn]('S-1', 'p1'), /(取得できません|管理者のみ)/, fn));
  assert.strictEqual(e.calls.length, 0);
});

// ---- 未設定なら、何を設定するかを知らせる ----
assert.throws(() => world({}, { props: {} }).startGraduatePhotoPick(1), /PHOTOS_CLIENT_ID と PHOTOS_CLIENT_SECRET/);

// ---- 接続 → 選ぶ → 受け取る → 片づける ----
{
  const e = world();
  const { u, s, page } = connect(e);
  assert.strictEqual(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.strictEqual(u.searchParams.get('scope'), SCOPE);
  assert.strictEqual(u.searchParams.get('redirect_uri'), 'https://script.google.com/macros/d/SCRIPT_ID/usercallback');
  assert.strictEqual(u.searchParams.get('access_type'), null); // リフレッシュトークンは求めない
  assert.strictEqual(typeof e[s.method], 'function');
  assert.match(page, /接続しました/);
  assert(!/AT|CODE|sec/.test(page));
  const st = e.startGraduatePhotoPick(2, true);
  assert.deepStrictEqual(st, { id: 'S-1', url: 'https://photos.google.com/picker/S-1/autoclose', every: 5, limit: 1799.5 });
  const post = e.calls.find(c => c.url.endsWith('/sessions'));
  assert.deepStrictEqual(JSON.parse(post.o.payload), { pickingConfig: { maxItemCount: '2' } });
  assert.strictEqual(post.o.headers.Authorization, 'Bearer AT');
  const got = e.checkGraduatePhotoPick('S-1');
  assert.deepStrictEqual(got, { ready: true, items: [{ id: 'p1', name: 'a.heic', photo: true }, { id: 'v1', name: 'b.mp4', photo: false }] });
  const ph = e.fetchGraduatePhoto('S-1', 'p1');
  assert.deepStrictEqual(ph, { name: 'a.heic', type: 'image/jpeg', data: Buffer.from('JPEG').toString('base64') });
  assert.strictEqual(e.calls[e.calls.length - 1].o.headers.Authorization, 'Bearer AT');
  [st, got, ph].forEach(v => assert(!/AT"|lh3\.example/.test(JSON.stringify(v))));
  ['v1', 'zz', 'https://evil.example/'].forEach(id => assert.throws(() => e.fetchGraduatePhoto('S-1', id), /見つかりません/));
  ['', '../x', 'a?b=1'].forEach(id => assert.throws(() => e.checkGraduatePhotoPick(id), /正しくありません/));
  e.endGraduatePhotoPick('S-1');
  e.endGraduatePhotoPick('S-9'); // 失敗しても止めない
  // どこにも保存しない
  assert.strictEqual(e.writes.length, 0);
  assert.deepStrictEqual(e.props, PROPS);
}
{ const e = world(); [[0, '1'], [99, '4'], ['x', '1'], [3, '3']].forEach(([n, want]) => { e.cache.gradPhotoToken = 'AT'; e.startGraduatePhotoPick(n); assert.strictEqual(JSON.parse(e.calls.pop().o.payload).pickingConfig.maxItemCount, want); }); }
{ const e = world({ 'get sessions/S-1': res(200, { id: 'S-1' }) }); e.cache.gradPhotoToken = 'AT'; assert.deepStrictEqual(e.checkGraduatePhotoPick('S-1'), { ready: false }); }

// ---- 接続を待つ間は URL を作り直さない。自分が始めた接続だけを、1回だけ受け付ける ----
{
  const e = world();
  assert.deepStrictEqual(e.startGraduatePhotoPick(1, true), { waiting: true });
  assert.match(e.graduatePhotoCallback({ parameter: { code: 'CODE' } }), /期限が切れました/);
  e.startGraduatePhotoPick(1);
  assert.match(e.graduatePhotoCallback({ parameter: { code: 'CODE', nonce: 'x' } }), /期限が切れました/);
  assert.strictEqual(e.calls.length, 0);
  const { s } = connect(e);
  assert.match(e.graduatePhotoCallback({ parameter: Object.assign({ code: 'CODE' }, s.args) }), /期限が切れました/);
}
{
  const e = world();
  const s = JSON.parse(new URL(e.startGraduatePhotoPick(1).authUrl).searchParams.get('state'));
  assert.match(e.graduatePhotoCallback({ parameter: Object.assign({ error: 'access_denied' }, s.args) }), /許可されませんでした/);
  assert.strictEqual(e.cache.gradPhotoToken, undefined);
}
assert.match(connect(world({ 'post https://oauth2.googleapis.com/token': res(401, 'invalid_client') })).page, /シークレットを確認/);
assert.match(connect(world({ 'post https://oauth2.googleapis.com/token': res(200, { access_token: 'AT', scope: 'openid' }) })).page, /許可がありません/);

// ---- Google 側のエラー ----
{ const e = world({ 'get sessions/S-1': res(401, '') }); e.cache.gradPhotoToken = 'AT'; assert.throws(() => e.checkGraduatePhotoPick('S-1'), /期限が切れました/); assert.strictEqual(e.cache.gradPhotoToken, undefined); }
{ const e = world({ 'post sessions': res(403, '{"reason":"SERVICE_DISABLED"}') }); e.cache.gradPhotoToken = 'AT'; assert.throws(() => e.startGraduatePhotoPick(1), /Picker API が有効になっていません/); }
{ const e = world({ 'post sessions': res(500, 'x') }); e.cache.gradPhotoToken = 'AT'; assert.throws(() => e.startGraduatePhotoPick(1), /HTTP 500/); }

console.log('graduate-photo: all tests passed');
