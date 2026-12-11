import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SpreadsheetFile, Workbook } from '@oai/artifact-tool';

const outDir = new URL('../', import.meta.url);
const workbook = Workbook.create();
const transactions = workbook.worksheets.add('Transactions');
const instructions = workbook.worksheets.add('Instructions');
const headers = [
  'Date', 'Description', 'Merchant', 'Amount (INR)', 'Type', 'Category',
  'Account', 'Payment Method', 'Classification', 'Notes', 'Tags',
  'Reference Number', 'Transaction ID',
];
const font = 'Helvetica Neue';

for (const sheet of [transactions, instructions]) sheet.showGridLines = false;

transactions.getRange('A2').values = [['x']];
transactions.getRange('A2').format.font = { name: font, size: 10, color: '#D7DEE2' };
transactions.getRange('B2').values = [['Daily Expense Tracker']];
transactions.getRange('B3').values = [['Transactions']];
transactions.getRange('B2:N2').format.font = { name: font, size: 14, bold: true, color: '#233B50' };
transactions.getRange('B2:N2').format.borders = { bottom: { style: 'thin' } };
transactions.getRange('B3:N3').format.font = { name: font, size: 10, color: '#68757D' };
transactions.getRange('B5:N5').values = [headers];
transactions.getRange('B5:N5').format = {
  fill: '#233B50',
  font: { name: font, size: 10, bold: true, color: '#FFFFFF' },
  horizontalAlignment: 'center',
  verticalAlignment: 'center',
  wrapText: true,
};
transactions.getRange('B6:N1005').format = {
  fill: '#FFF5D6',
  font: { name: font, size: 10, color: '#28343A' },
  verticalAlignment: 'center',
};
transactions.getRange('B5:N1005').format.rowHeight = 18;
transactions.getRange('B6:B1005').format.numberFormat = 'dd-mmm-yyyy';
transactions.getRange('E6:E1005').format.numberFormat = '₹#,##0.00';
transactions.getRange('F6:F1005').dataValidation = {
  rule: { type: 'list', values: ['expense', 'income', 'transfer', 'refund'] },
};
transactions.getRange('E6:E1005').dataValidation = {
  rule: { type: 'decimal', operator: 'greaterThanOrEqual', formula1: 0.01 },
};
const widths = {
  A: 2.83, B: 14, C: 25, D: 23, E: 16, F: 14, G: 22, H: 20,
  I: 18, J: 24, K: 34, L: 22, M: 22, N: 22,
};
for (const [column, width] of Object.entries(widths)) {
  transactions.getRange(`${column}:${column}`).format.columnWidth = width;
}
transactions.tables.add('B5:N1005', true, 'TransactionsTable');
transactions.freezePanes.freezeRows(5);

instructions.getRange('A2').values = [['x']];
instructions.getRange('A2').format.font = { name: font, size: 10, color: '#D7DEE2' };
instructions.getRange('B2').values = [['Using the expense tracker']];
instructions.getRange('B3').values = [['Instructions']];
instructions.getRange('B2:C2').format.font = { name: font, size: 14, bold: true, color: '#233B50' };
instructions.getRange('B2:C2').format.borders = { bottom: { style: 'thin' } };
instructions.getRange('B5:C10').values = [
  ['Step', 'What to do'],
  [1, 'Open the Transactions tab and enter one transaction per row, starting at row 6.'],
  [2, 'Fill Date, Description, Amount (INR), Type, and Transaction ID for each row.'],
  [3, 'Use one unique Transaction ID per transaction. Keep it unchanged when editing that row.'],
  [4, 'Use expense, income, transfer, or refund in Type. Enter amounts as positive numbers.'],
  [5, 'In Finch, select Settings, then Link Excel workbook. Choose this file once. Finch checks for saved changes while the dashboard is open.'],
];
instructions.getRange('B5:C5').format = {
  fill: '#233B50', font: { name: font, size: 10, bold: true, color: '#FFFFFF' },
  horizontalAlignment: 'center', verticalAlignment: 'center',
};
instructions.getRange('B6:C10').format = {
  font: { name: font, size: 10, color: '#28343A' },
  wrapText: true, verticalAlignment: 'center',
};
instructions.getRange('B5:C10').format.rowHeight = 30;
instructions.getRange('B:B').format.columnWidth = 12;
instructions.getRange('C:C').format.columnWidth = 100;
instructions.getRange('A:A').format.columnWidth = 2.83;
instructions.getRange('D:D').format.columnWidth = 2.83;
instructions.getRange('B6:B10').format.horizontalAlignment = 'center';

workbook.worksheets.setActiveWorksheet('Transactions');
workbook.recalculate();
const preview = await workbook.render({ sheetName: 'Transactions', range: 'A1:N12', scale: 1.5, format: 'png' });
await fs.writeFile(new URL('../expense_tracker_preview.png', import.meta.url), new Uint8Array(await preview.arrayBuffer()));
const xlsx = await SpreadsheetFile.exportXlsx(workbook);
await xlsx.save(fileURLToPath(new URL('../Expense_Daily_Tracker.xlsx', import.meta.url)));
console.log(await workbook.inspect({ kind: 'sheet,table', maxChars: 1500, tableMaxRows: 3, tableMaxCols: 13 }));
console.log('Saved template workbook.');
