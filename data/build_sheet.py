"""Build dist/budget-site-data.xlsx from data/seed.json (import into Google Sheets)."""
import json, sys, datetime, pathlib
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = pathlib.Path(__file__).resolve().parent.parent
seed = json.loads((ROOT / 'data' / 'seed.json').read_text(encoding='utf-8'))
today = datetime.date.today()
UNITS = '"แผนงาน,การเงิน,พัสดุ,ทั่วไป"'

wb = Workbook()
HEAD_FILL = PatternFill('solid', fgColor='1D4ED8')

def tab(title, headers, rows, widths, first=False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = title
    ws.append(headers)
    for r in rows: ws.append(r)
    for i, w in enumerate(widths): ws.column_dimensions[chr(65 + i)].width = w
    for c in ws[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = HEAD_FILL; c.alignment = Alignment(vertical='center')
    ws.freeze_panes = 'A2'
    return ws

def dv(ws, formula, col):
    v = DataValidation(type='list', formula1=formula, allow_blank=True)
    ws.add_data_validation(v); v.add(f'{col}2:{col}1000')

tab('ตั้งค่า', ['คีย์', 'ค่า', 'คำอธิบาย'], seed['settings'], [14, 70, 30], first=True)

ann_rows = [[f'a{i+1}', t, d, u, l, p, today, today + datetime.timedelta(days=30), True]
            for i, (t, d, u, l, p) in enumerate(seed['announcements'])]
ws = tab('ประกาศ', ['id', 'หัวข้อ', 'รายละเอียด', 'งาน', 'ลิงก์', 'ปักหมุด', 'วันเริ่มแสดง', 'วันหมดอายุ', 'แสดง'], ann_rows, [10, 50, 40, 10, 40, 9, 14, 14, 8])
dv(ws, UNITS, 'D'); dv(ws, '"TRUE,FALSE"', 'F'); dv(ws, '"TRUE,FALSE"', 'I')

ev_rows = [[f'e{i+1}', t, ty, u, today + datetime.timedelta(days=s), (today + datetime.timedelta(days=e)) if e else '', '', '', True]
           for i, (t, ty, u, s, e) in enumerate(seed['events'])]
ws = tab('กำหนดการ', ['id', 'หัวข้อ', 'ประเภท', 'งาน', 'วันเริ่ม', 'วันสิ้นสุด', 'รายละเอียด', 'ลิงก์', 'แสดง'], ev_rows, [10, 50, 12, 10, 14, 14, 40, 40, 8])
dv(ws, '"กำหนดส่ง,การใช้เงิน,กิจกรรม"', 'C'); dv(ws, UNITS, 'D'); dv(ws, '"TRUE,FALSE"', 'I')

doc_rows = [[f'd{i+1}', pg, cat, title, desc, icon, link, btn, i + 1, True, home]
            for i, (pg, cat, title, desc, icon, link, btn, home) in enumerate(seed['documents'])]
ws = tab('เอกสาร', ['id', 'หน้า', 'หมวด', 'ชื่อ', 'คำอธิบาย', 'ไอคอน', 'ลิงก์', 'ข้อความปุ่ม', 'ลำดับ', 'แสดง', 'ทางลัดหน้าแรก'], doc_rows, [8, 10, 26, 44, 44, 7, 50, 16, 7, 8, 13])
dv(ws, '"แผนงาน,การเงิน"', 'B'); dv(ws, '"TRUE,FALSE"', 'J'); dv(ws, '"TRUE,FALSE"', 'K')

WF_HEAD = ['ลำดับ', 'ไอคอน', 'ขั้นตอน', 'ระยะเวลา', 'จุดตัดสินใจ', 'ถ้าผ่าน', 'ถ้าไม่ผ่าน', 'แสดง']
wf_rows = [[i + 1, ic, t, tm, dec, y, n, True] for i, (ic, t, tm, dec, y, n) in enumerate(seed['workflow'])]
ws = tab('ขั้นตอน', WF_HEAD, wf_rows, [7, 7, 60, 12, 12, 40, 40, 8])
dv(ws, '"TRUE,FALSE"', 'E'); dv(ws, '"TRUE,FALSE"', 'H')

# Separate CSV for sheets created before this tab existed: File → Import → "Insert new sheet(s)".
import csv
with open(ROOT / 'dist' / 'ขั้นตอน.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.writer(f); w.writerow(WF_HEAD)
    for r in wf_rows: w.writerow(['TRUE' if v is True else 'FALSE' if v is False else v for v in r])

tab('ผู้ดูแล', ['อีเมล', 'ชื่อ'], [['your.name@smschool.ac.th', 'ใส่อีเมลผู้ดูแลแทนแถวนี้']], [36, 30])

for w in wb.worksheets:
    for row in w.iter_rows(min_row=2):
        for c in row:
            if isinstance(c.value, datetime.date): c.number_format = 'yyyy-mm-dd'

out = ROOT / 'dist' / 'budget-site-data.xlsx'
out.parent.mkdir(exist_ok=True)
wb.save(out)
print(out)
