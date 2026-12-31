import assert from 'node:assert/strict'
import { statement } from './historySql'

export function runSqlStatementTest() {
  for (const prefix of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE TABLE IF NOT EXISTS', 'CREATE INDEX IF NOT EXISTS']) {
    const body = "'two  spaces\nand a tab\t' -- keep newline\n?"
    const value = '  unchanged\n'
    const result = statement('  \n' + prefix.replaceAll(' ', '\n  ') + '\r\n\t' + body, value)
    assert.equal(result.sql, prefix + ' ' + body)
    assert.deepEqual(result.args, [value])
  }
  assert.equal(statement('SELECTED\n1').sql, 'SELECTED\n1')
  assert.equal(statement('DROP\nTABLE songs').sql, 'DROP\nTABLE songs')
  return 0
}
