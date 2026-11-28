param([ValidateSet('Word','Slides')][string]$Kind='Word')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskDocs=Join-Path $taskRoot 'docs/beautybook-mvp48/deliverables'
$taskQa=Join-Path $taskRoot '.local/mvp48'
if($Kind -eq 'Word'){
 $taskWord=$null;$taskDocument=$null
 try{
  $taskWord=New-Object -ComObject Word.Application
  $taskWord.Visible=$false;$taskWord.DisplayAlerts=0
  $taskPath=Join-Path $taskDocs 'BeautyBook_MVP48_BaoCao.docx'
  $taskDocument=$taskWord.Documents.Open($taskPath,$false,$false)
  for($taskRound=0;$taskRound -lt 2;$taskRound++){
   $taskDocument.Fields.Update()|Out-Null
   foreach($taskToc in $taskDocument.TablesOfContents){$taskToc.Update()}
   foreach($taskFigures in $taskDocument.TablesOfFigures){$taskFigures.Update()}
   $taskDocument.Repaginate()
  }
  $taskDocument.Save()
  $taskPdf=Join-Path $taskQa 'report-render-086/BeautyBook_MVP48_BaoCao.pdf'
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $taskPdf)|Out-Null
  $taskDocument.ExportAsFixedFormat($taskPdf,17)
  @{renderer='Installed Microsoft Word COM hidden';pages=$taskDocument.ComputeStatistics(2);tables=$taskDocument.Tables.Count;toc=$taskDocument.TablesOfContents.Count;listsOfFigures=$taskDocument.TablesOfFigures.Count;pdf=$taskPdf}|ConvertTo-Json -Compress
 }finally{
  if($taskDocument){$taskDocument.Close(0)}
  if($taskWord){$taskWord.Quit();[Runtime.InteropServices.Marshal]::FinalReleaseComObject($taskWord)|Out-Null}
 }
}else{
 $taskPowerpoint=$null;$taskPresentation=$null
 try{
  $taskPowerpoint=New-Object -ComObject PowerPoint.Application
  $taskPresentation=$taskPowerpoint.Presentations.Open((Join-Path $taskDocs 'BeautyBook_MVP48_TrinhBay.pptx'),$true,$false,$false)
  $taskSlideDir=Join-Path $taskQa 'slides-render-086';New-Item -ItemType Directory -Force -Path $taskSlideDir|Out-Null
  $taskPresentation.Export($taskSlideDir,'PNG',1600,900)
  $taskPresentation.SaveAs((Join-Path $taskSlideDir 'BeautyBook_MVP48_TrinhBay.pdf'),32)
  @{renderer='Installed PowerPoint COM without window';slides=$taskPresentation.Slides.Count;pngDirectory=$taskSlideDir}|ConvertTo-Json -Compress
 }finally{
  if($taskPresentation){$taskPresentation.Close()}
  if($taskPowerpoint){$taskPowerpoint.Quit();[Runtime.InteropServices.Marshal]::FinalReleaseComObject($taskPowerpoint)|Out-Null}
 }
}
