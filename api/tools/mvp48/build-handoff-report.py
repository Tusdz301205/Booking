"""Create the Vietnamese implementation report with bundled python-docx."""
import json,re
from pathlib import Path
from docx import Document
from docx.shared import Cm,Pt,RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION_START
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
root=Path(__file__).resolve().parents[2]
base=root/'docs/beautybook-mvp48'
out=base/'deliverables';out.mkdir(exist_ok=True)
doc=Document()
def el(tag,attrs={}):
 x=OxmlElement('w:'+tag)
 for k,v in attrs.items():x.set(qn('w:'+k),str(v))
 return x
def field(p,code,text=''):
 run=p.add_run();begin=el('fldChar',{'fldCharType':'begin'});ins=el('instrText');ins.set(qn('xml:space'),'preserve');ins.text=code
 run._r.append(begin);run._r.append(ins);run._r.append(el('fldChar',{'fldCharType':'separate'}));t=el('t');t.text=text;run._r.append(t);run._r.append(el('fldChar',{'fldCharType':'end'}))
 return run
for name in ['Normal','Title','Heading 1','Heading 2','Heading 3','Caption','TOC 1','TOC 2','TOC 3']:
 try:style=doc.styles[name]
 except KeyError:style=doc.styles.add_style(name,1)
 style.font.name='Times New Roman';style.font.size=Pt(13);style.font.color.rgb=RGBColor(0,0,0)
 style._element.get_or_add_rPr().append(el('rFonts',{'ascii':'Times New Roman','hAnsi':'Times New Roman','eastAsia':'Times New Roman'}))
 style.paragraph_format.widow_control=True;style.paragraph_format.space_after=Pt(6);style.paragraph_format.line_spacing=1.15
 style.paragraph_format.first_line_indent=Cm(0)
for border in list(doc.styles['Title']._element.xpath('.//w:pBdr')):
 border.getparent().remove(border)
doc.styles['Normal'].paragraph_format.first_line_indent=Cm(1)
doc.styles['Normal'].paragraph_format.alignment=WD_ALIGN_PARAGRAPH.JUSTIFY
doc.styles['Title'].font.size=Pt(18);doc.styles['Title'].font.bold=True;doc.styles['Title'].paragraph_format.alignment=WD_ALIGN_PARAGRAPH.CENTER
for level in range(1,4):
 s=doc.styles[f'Heading {level}'];s.font.size=Pt(14 if level==1 else 13);s.font.bold=True;s.font.italic=level==3
 s.paragraph_format.keep_with_next=True;s.paragraph_format.space_before=Pt(12 if level==1 else 8)
doc.styles['Heading 1'].paragraph_format.page_break_before=True
doc.styles['Caption'].font.size=Pt(11);doc.styles['Caption'].paragraph_format.alignment=WD_ALIGN_PARAGRAPH.CENTER
numroot=doc.part.numbering_part.element;ab=el('abstractNum',{'abstractNumId':99});ab.append(el('multiLevelType',{'val':'multilevel'}))
for i in range(3):
 lvl=el('lvl',{'ilvl':i});lvl.append(el('start',{'val':1}));lvl.append(el('numFmt',{'val':'decimal'}));lvl.append(el('lvlText',{'val':'.'.join('%'+str(j+1) for j in range(i+1))}));lvl.append(el('pStyle',{'val':f'Heading{i+1}'}));ab.append(lvl)
numroot.append(ab);num=el('num',{'numId':99});num.append(el('abstractNumId',{'val':99}));numroot.append(num)
for i in range(3):
 ppr=doc.styles[f'Heading {i+1}']._element.get_or_add_pPr();np=el('numPr');np.append(el('ilvl',{'val':i}));np.append(el('numId',{'val':99}));ppr.append(np)
def section_setup(s,number=None):
 s.page_width=Cm(21);s.page_height=Cm(29.7);s.top_margin=Cm(2);s.bottom_margin=Cm(2);s.left_margin=Cm(3);s.right_margin=Cm(2);s.header_distance=Cm(0.8);s.footer_distance=Cm(0.8)
 if number:
  n=s._sectPr.find(qn('w:pgNumType'))
  if n is None:n=el('pgNumType');s._sectPr.append(n)
  n.set(qn('w:start'),'1');n.set(qn('w:fmt'),number)
def navigation(s,number):
 section_setup(s,number);s.header.is_linked_to_previous=False;s.footer.is_linked_to_previous=False
 h=s.header.paragraphs[0];h.text='BeautyBook MVP48    Báo cáo triển khai';h.paragraph_format.first_line_indent=Cm(0)
 for run in h.runs:run.font.name='Times New Roman';run.font.size=Pt(10)
 borders=el('pBdr');borders.append(el('bottom',{'val':'single','sz':4,'color':'808080'}));h._p.get_or_add_pPr().append(borders)
 f=s.footer.paragraphs[0];f.alignment=WD_ALIGN_PARAGRAPH.CENTER;f.paragraph_format.first_line_indent=Cm(0);field(f,' PAGE ','1').font.size=Pt(11)
section_setup(doc.sections[0]);doc.sections[0].different_first_page_header_footer=True
source=(base/'BAO_CAO_TRIEN_KHAI.md').read_text(encoding='utf-8').splitlines()
for line in source[:source.index('## Tổng quan bài toán và kết quả')]:
 if not line.strip():continue
 p=doc.add_paragraph(line.lstrip('# ').strip(),style='Title' if line.startswith('# ') else 'Normal');p.paragraph_format.first_line_indent=Cm(0);p.alignment=WD_ALIGN_PARAGRAPH.CENTER
nav=doc.add_section(WD_SECTION_START.NEW_PAGE);nav.different_first_page_header_footer=False;navigation(nav,'lowerRoman')
p=doc.add_paragraph('MỤC LỤC');p.paragraph_format.first_line_indent=Cm(0);p.runs[0].bold=True;p.runs[0].font.size=Pt(14)
field(doc.add_paragraph(),' TOC \\o "1-3" \\h \\z \\u ','Mục lục được cập nhật khi xuất bản')
doc.add_paragraph('DANH MỤC BẢNG VÀ HÌNH').paragraph_format.first_line_indent=Cm(0)
field(doc.add_paragraph(),' TOC \\h \\z \\c "Bảng" ','Danh mục bảng')
field(doc.add_paragraph(),' TOC \\h \\z \\c "Hình" ','Danh mục hình')
body=doc.add_section(WD_SECTION_START.NEW_PAGE);body.different_first_page_header_footer=False;navigation(body,'decimal')
caption_id=0
def caption(kind,title,keep=False,reference=True):
 global caption_id
 caption_id+=1;bookmark='asset'+str(caption_id);ident=100+caption_id
 if reference:
  ref=doc.add_paragraph();ref.add_run('Nội dung được trình bày tại '+kind.lower()+' ');field(ref,' REF '+bookmark+' \\h ',str(caption_id));ref.add_run('.')
 p=doc.add_paragraph(style='Caption');p.paragraph_format.keep_with_next=keep;p.add_run(kind+' ')
 p._p.append(el('bookmarkStart',{'id':ident,'name':bookmark}));field(p,' SEQ '+kind+' \\* ARABIC ',str(caption_id));p._p.append(el('bookmarkEnd',{'id':ident}));p.add_run(' '+title)
 return p
def table(rows,title):
 caption('Bảng',title,True);t=doc.add_table(rows=1,cols=len(rows[0]));t.autofit=False
 widths=[16/len(rows[0])]*len(rows[0])
 if len(rows[0])==3:widths=[3.8,4.0,8.2]
 for i,width in enumerate(widths):t.columns[i].width=Cm(width)
 for index,row in enumerate(rows):
  cells=t.rows[0].cells if index==0 else t.add_row().cells
  pr=t.rows[index]._tr.get_or_add_trPr();pr.append(el('cantSplit'))
  if index==0:pr.append(el('tblHeader'))
  for i,text in enumerate(row):
   cells[i].width=Cm(widths[i]);cells[i].text=text.strip();tcpr=cells[i]._tc.get_or_add_tcPr();borders=el('tcBorders')
   for edge in ['top','left','bottom','right']:borders.append(el(edge,{'val':'single','sz':4,'color':'D9D9D9'}))
   tcpr.append(borders);marg=el('tcMar')
   for k in ['top','bottom']:marg.append(el(k,{'w':90,'type':'dxa'}))
   for k in ['left','right']:marg.append(el(k,{'w':100,'type':'dxa'}))
   tcpr.append(marg);tcpr.append(el('vAlign',{'val':'center'}))
   if index==0:tcpr.append(el('shd',{'fill':'EEEEEE'}))
   for p in cells[i].paragraphs:
    p.paragraph_format.first_line_indent=Cm(0);p.paragraph_format.space_after=Pt(3);p.paragraph_format.space_before=Pt(3);p.alignment=WD_ALIGN_PARAGRAPH.CENTER if index==0 else WD_ALIGN_PARAGRAPH.LEFT
    for run in p.runs:run.font.size=Pt(11);run.bold=index==0
 table_end=doc.add_paragraph();table_end.paragraph_format.first_line_indent=Cm(0);table_end.paragraph_format.space_after=Pt(3)
lines=source[source.index('## Tổng quan bài toán và kết quả'):];i=0
while i<len(lines):
 line=lines[i].strip()
 if not line:i+=1;continue
 if line.startswith('## '):doc.add_paragraph(line[3:].upper(),style='Heading 1')
 elif line.startswith('### '):doc.add_paragraph(line[4:],style='Heading 2')
 elif line.startswith('|'):
  rows=[]
  while i<len(lines) and lines[i].strip().startswith('|'):
   values=[x.strip() for x in lines[i].strip().strip('|').split('|')]
   if not all(re.match(r'^:?-+:?$',x) for x in values):rows.append(values)
   i+=1
  table(rows,'Phân quyền actor' if 'Actor' in rows[0] else 'Kết quả kiểm thử theo tầng');continue
 elif line.startswith('!['):
  m=re.match(r'!\[(.*?)\]\((.*?)\)',line);image=(base/m.group(2)).resolve();ref=doc.add_paragraph();ref.add_run('Giao diện được minh họa tại hình ');field(ref,' REF asset'+str(caption_id+1)+' \\h ',str(caption_id+1));ref.add_run('.');p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.first_line_indent=Cm(0);p.paragraph_format.keep_with_next=True
  p.add_run().add_picture(str(image),height=Cm(13));caption('Hình',m.group(1),reference=False)
 else:
  p=doc.add_paragraph(line)
  # Long source identifiers read better without expanded justified gaps.
  if line.startswith('Nguồn nội bộ chính gồm '):p.alignment=WD_ALIGN_PARAGRAPH.LEFT
 i+=1
models=json.loads((base/'evidence/implementation-reference.json').read_text(encoding='utf-8'))['models']
table([['Model','Bảng vật lý']]+[[m['name'],m['table']] for m in models],'Danh mục 48 model active')
doc.settings.element.append(el('updateFields',{'val':'true'}));doc.core_properties.title='BeautyBook MVP48 Báo cáo triển khai và kiểm thử';doc.core_properties.author='';doc.core_properties.last_modified_by='';doc.core_properties.subject='Bàn giao development theo bằng chứng MVP48';doc.core_properties.comments=''
target=out/'BeautyBook_MVP48_BaoCao.docx';doc.save(target);print(str(target))
