// Attachments: allowed types, limits, safe storage names, sizes.
import assert from 'node:assert/strict';
import { classify, fitSize, safeName, fmtSize, fileBadge, ACCEPT, MAX_SIZE } from '../src/lib/files.js';

assert.equal(classify('ponuka.pdf', 'application/pdf', 1000).kind, 'doc');
assert.equal(classify('Zmluva.DOCX', '', 1000).mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); // Android without type
assert.equal(classify('rozpočet.xlsx', 'application/octet-stream', 1000).kind, 'doc');
assert.equal(classify('IMG_0001.HEIC', '', 5e6).kind, 'image');
assert.equal(classify('image.jpg', 'image/jpeg', 30e6).kind, 'image');            // photos are shrunk → no 10 MB check
assert.ok(classify('velky.pdf', 'application/pdf', MAX_SIZE + 1).error.includes('10 MB'));
assert.ok(classify('virus.exe', 'application/x-msdownload', 10).error);
assert.ok(classify('archiv.zip', 'application/zip', 10).error);

assert.deepEqual(fitSize(4032, 3024, 1600), { w: 1600, h: 1200 });
assert.deepEqual(fitSize(3024, 4032, 400), { w: 300, h: 400 });
assert.deepEqual(fitSize(800, 600, 1600), { w: 800, h: 600 });                     // never upscale

assert.equal(safeName('Faktúra č. 12/2026.pdf'), 'Faktura-c.-12-2026.pdf');
assert.ok(!/[/\\]|\.\./.test(safeName('../../etc/passwd')));
assert.equal(safeName('ľščťžýáíé.docx'), 'lsctzyaie.docx');
assert.equal(safeName('.pdf'), 'subor.pdf');
assert.ok(!safeName('a/b\\c.pdf').includes('/'));

assert.equal(fmtSize(512), '512 B');
assert.equal(fmtSize(300 * 1024), '300 kB');
assert.equal(fmtSize(2.5 * 1024 * 1024), '2,5 MB');
assert.equal(fileBadge('application/pdf', 'a.pdf'), 'PDF');
assert.equal(fileBadge('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'a.xlsx'), 'XLS');
assert.ok(ACCEPT.startsWith('image/*') && ACCEPT.includes('.docx'));
console.log('OK');
