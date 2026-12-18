import ExcelJS from "exceljs";
import { recordingsBucket, ObjectId } from "@/lib/server/practical-db";

const TEXT_EXTENSIONS = new Set([".txt",".md",".js",".jsx",".ts",".tsx",".py",".java",".c",".cpp",".cs",".html",".css",".json",".xml",".sql",".csv",".log",".ini",".yaml",".yml",".dart",".php",".go",".rs"]);
function extension(name: string) { const index=name.lastIndexOf("."); return index>=0?name.slice(index).toLowerCase():""; }
async function fileBuffer(id: ObjectId): Promise<Buffer> {
  const bucket=await recordingsBucket(),chunks:Buffer[]=[];
  await new Promise<void>((resolve,reject)=>{
    const stream=bucket.openDownloadStream(id);
    stream.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));
    stream.once("error",reject);stream.once("end",resolve);
  });
  return Buffer.concat(chunks);
}
export async function extractPracticalEvidence(uploads: Array<{fileId: ObjectId|string;filename:string;kind:string;size:number}>) {
  const output: Array<{filename:string;kind:string;size:number;extractedText:string;extraction:string}>=[];
  let budget=24000;
  for(const item of uploads.filter(upload=>upload.kind==="evidence").slice(0,12)){
    if(budget<=0)break;
    try{
      const id=item.fileId instanceof ObjectId?item.fileId:new ObjectId(String(item.fileId));
      if(item.size>5*1024*1024){output.push({filename:item.filename,kind:item.kind,size:item.size,extractedText:"",extraction:"File exceeds the 5 MB AI extraction limit; teacher must inspect it directly."});continue;}
      const buffer=await fileBuffer(id),ext=extension(item.filename);
      let extractedText="",extraction="metadata-only";
      if(TEXT_EXTENSIONS.has(ext)){
        extractedText=buffer.toString("utf8").replace(/\u0000/g,"").slice(0,Math.min(10000,budget));
        extraction="text";
      }else if(ext===".xlsx"){
        const workbook=new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
        const rows:string[]=[];
        workbook.eachSheet(sheet=>{
          rows.push("SHEET: "+sheet.name);
          sheet.eachRow((row,rowNumber)=>{
            const values=(row.values as unknown[]).slice(1).map(value=>typeof value==="object"?JSON.stringify(value):String(value??""));
            rows.push(rowNumber+": "+values.join(" | "));
          });
        });
        extractedText=rows.join("\n").slice(0,Math.min(12000,budget));
        extraction="excel-workbook";
      }else if(ext===".pdf"){
        extractedText="PDF uploaded; text extraction is not enabled for this file type in this release. Teacher must inspect the PDF.";
        extraction="manual-review";
      }else{
        extractedText="Binary or proprietary format. Ask the student to export reports to PDF, CSV or XLSX for AI-assisted checking.";
        extraction="manual-review";
      }
      budget-=extractedText.length;
      output.push({filename:item.filename,kind:item.kind,size:item.size,extractedText,extraction});
    }catch(error){
      output.push({filename:item.filename,kind:item.kind,size:item.size,extractedText:"",extraction:error instanceof Error?error.message:"Extraction failed"});
    }
  }
  return output;
}

export function selectPracticalScreenshotUploads<T extends {kind:string;uploadedAt?:Date|string;filename?:string;fileId:ObjectId|string;size:number}>(uploads:T[],maxSamples=24):T[] {
  const sorted=uploads.filter(item=>item.kind==="screenshot").slice().sort((a,b)=>new Date(a.uploadedAt instanceof Date?a.uploadedAt.getTime():a.uploadedAt||0).getTime()-new Date(b.uploadedAt instanceof Date?b.uploadedAt.getTime():b.uploadedAt||0).getTime());
  if(sorted.length<=maxSamples)return sorted;
  const selected:T[]=[];
  for(let index=0;index<maxSamples;index++){
    const sourceIndex=Math.round(index*(sorted.length-1)/(maxSamples-1));
    const item=sorted[sourceIndex];
    if(item&&!selected.includes(item))selected.push(item);
  }
  return selected;
}

export async function extractPracticalScreenshots(uploads: Array<{fileId:ObjectId|string;kind:string;size:number}>) {
  const parts: Array<{inlineData:{data:string;mimeType:string}}> = [];
  for (const item of uploads.filter(upload=>upload.kind==="screenshot")) {
    try {
      if (item.size > 2 * 1024 * 1024) continue;
      const id=item.fileId instanceof ObjectId?item.fileId:new ObjectId(String(item.fileId));
      const buffer=await fileBuffer(id);
      parts.push({inlineData:{data:buffer.toString("base64"),mimeType:"image/jpeg"}});
    } catch {}
  }
  return parts;
}
