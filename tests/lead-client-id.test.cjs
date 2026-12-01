// Legacy Apps Script receiver regressions; production forms use the server JSON API.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const receiver = fs.readFileSync(path.join(root, 'integrations/google-apps-script/lead-receiver.gs'), 'utf8');
const requestId = '11111111-2222-4333-8444-555555555555';

function runReceiver() {
  const rows = [];
  let appendFails = false;
  const sheet = {
    getMaxColumns: () => 18,
    getLastRow: () => rows.length + 1,
    getRange(row, column) {
      if (row === 1 && column === 18) return { getDisplayValue: () => 'ID заявки' };
      return {
        createTextFinder(value) {
          return { matchEntireCell: () => ({ findNext: () => rows.find(r => r[17] === value) || null }) };
        }
      };
    },
    appendRow(value) {
      if (appendFails) throw new Error('Sheets unavailable');
      rows.push(value);
    }
  };
  const lock = { tryLock: () => true, releaseLock() {} };
  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: () => sheet }),
      flush() {}
    },
    LockService: { getScriptLock: () => lock },
    ContentService: {
      MimeType: { JSON: 'JSON', JAVASCRIPT: 'JAVASCRIPT' },
      createTextOutput(text) { return { text, setMimeType(type) { this.type = type; return this; } }; }
    }
  };
  vm.runInNewContext(receiver, context);
  return { context, rows, failAppend() { appendFails = true; } };
}

test('приёмник сохраняет ClientID в Q, ID заявки в R и подтверждает только записанную строку', () => {
  const app = runReceiver();
  const data = { landing: 'Ремонт украшений', ym_client_id: '1234567890123456', request_id: requestId };
  assert.match(app.context.doGet({ parameter: { receipt: requestId } }).text, /"saved":false/);
  app.context.doPost({ parameter: data });
  assert.equal(app.rows.length, 1);
  assert.equal(app.rows[0].length, 18);
  assert.equal(app.rows[0][15], '');
  assert.equal(app.rows[0][16], "'1234567890123456");
  assert.equal(app.rows[0][17], requestId);
  assert.match(app.context.doGet({ parameter: { receipt: requestId } }).text, /"saved":true/);
  app.context.doPost({ parameter: data });
  assert.equal(app.rows.length, 1);
});

test('при ошибке записи приёмник не подтверждает заявку', () => {
  const app = runReceiver();
  app.failAppend();
  assert.throws(() => app.context.doPost({ parameter: { request_id: requestId } }), /Sheets unavailable/);
  assert.match(app.context.doGet({ parameter: { receipt: requestId } }).text, /"saved":false/);
});
