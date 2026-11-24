import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { dailyColumnSheets } from "./qaqc-daily-excel-columns";
import { DAILY_SHEET, dailySingleSheetLayout } from "./qaqc-daily-single-sheet";
import { makeQaqcReportingTemplate, parseQaqcReportingWorkbook } from "./qaqc-reporting-excel";
import { validateReportData } from "./qaqc-reporting-model";

const layout = dailySingleSheetLayout();
const block = (name: string) => layout.blocks.find(b => b.name === name)!;
const encode = (w: XLSX.WorkBook) => (XLSX.write(w, {type:"buffer",bookType:"xlsx"}) as Buffer).toString("base64");
const parse = (w: XLSX.WorkBook) => parseQaqcReportingWorkbook({
  reportType:"daily",base64:encode(w),validate:(type,data,baseline,submit)=>validateReportData(type,data,baseline,submit).errors,
});
const cell = (w: XLSX.WorkBook,r: number,c: number,value: number|string) => {
  w.Sheets[DAILY_SHEET]![XLSX.utils.encode_cell({r,c})]={t:typeof value==="number"?"n":"s",v:value};
};
function completed() {
  const w = XLSX.read(makeQaqcReportingTemplate("daily"),{type:"buffer"});
  for(const spec of dailyColumnSheets) spec.rows.forEach((row,index)=>row.paths.forEach((_,col)=>
    cell(w,block(spec.name).start+index,row.labels.length+col,col)));
  const revision = block("Revisions").start;
  ["Drawings","Submittals"].forEach((type,index)=>{
    cell(w,revision+index,0,type);cell(w,revision+index,1,"Rev 00");cell(w,revision+index,2,0);
  });
  cell(w,4,1,"No");
  return w;
}

describe("Single-sheet Daily Submission Excel template",()=>{
  it("has exactly one worksheet with every section, clear columns and styled input cells",()=>{
    const bytes=makeQaqcReportingTemplate("daily"),w=XLSX.read(bytes,{type:"buffer",cellStyles:true});
    expect(w.SheetNames).toEqual([DAILY_SHEET]);
    const rows=XLSX.utils.sheet_to_json<unknown[]>(w.Sheets[DAILY_SHEET]!,{header:1,blankrows:true});
    for(const section of layout.blocks)expect(rows[section.heading]![0]).toBe(section.name);
    expect(rows.flat().join(" ")).not.toContain("JSON");
    const files=unzipSync(bytes),document=new DOMParser().parseFromString(strFromU8(files["xl/worksheets/sheet1.xml"]!),"application/xml");
    const cells=Array.from(document.getElementsByTagName("c"));
    const first=block("Disciplines").start+1;
    expect(cells.find(c=>c.getAttribute("r")===`C${first}`)?.getAttribute("s")).toBe("4");
    expect(cells.find(c=>c.getAttribute("r")===`A${first}`)?.getAttribute("s")).toBe("5");
    expect(strFromU8(files["xl/styles.xml"]!)).toContain("FFFFF2CC");
    expect(strFromU8(files["xl/worksheets/sheet1.xml"]!)).toContain('state="frozen"');
  });
  it("writes actual Excel dropdowns including dependent entity/status lists, not just textual instructions",()=>{
    const files=unzipSync(makeQaqcReportingTemplate("daily"));
    const document=new DOMParser().parseFromString(strFromU8(files["xl/worksheets/sheet1.xml"]!),"application/xml");
    const validations=Array.from(document.getElementsByTagName("dataValidation"));
    const formula=(ref:string)=>validations.find(v=>v.getAttribute("sqref")===ref)?.textContent;
    expect(document.getElementsByTagName("dataValidations")[0]!.getAttribute("count")).toBe(String(validations.length));
    expect(formula("B5")).toBe('"Yes,No"');
    expect(formula(`A${block("Disciplines").start+1}`)).toBe('"Drawings,Submittals"');
    expect(formula(`B${block("Disciplines").start+1}`)).toContain("Civil");
    expect(formula(`B${block("Pending Days").start+1}`)).toBe(`IF($A${block("Pending Days").start+1}="Client",$H$2,$I$2:$I$6)`);
    for(const name of ["Document Types","Correspondence","Rejected Submissions","Revisions"])
      expect(formula(`A${block(name).start+1}`)).toBeTruthy();
    expect(validations.every(v=>v.getAttribute("showErrorMessage")==="1")).toBe(true);
    expect(strFromU8(files["xl/worksheets/sheet1.xml"]!)).toContain('hidden="true"');
  });
  it("uploads every section and validates the resulting data, preserving zero and cumulative input values",()=>{
    const result=parse(completed()),data=result.data as any;
    expect(result.errors).toEqual([]);
    expect(data.noUpdates).toBe(false);
    expect(data.disciplines.drawings.Civil).toEqual({approved:0,resubmit:1,rejected:2,underReview:3});
    expect(data.pending.Client).toEqual({underReview:{upTo7:0,days8To30:1,over30:2}});
    expect(Object.keys(data.pending.Algihaz)).toEqual(["A","B","C","D","E"]);
    expect(Object.keys(data.documentTypes)).toHaveLength(8);
    expect(data.correspondence).toEqual({incoming:0,outgoing:0});
    expect(data.rejectedSubmissions).toEqual({drawing:0,materials:0,calculation:0,general:0});
    expect(data.revisions).toEqual({drawings:[{name:"Rev 00",value:0}],submittals:[{name:"Rev 00",value:0}]});
  });
  it("allows an empty revision section without inventing revisions",()=>{
    const w=completed(),start=block("Revisions").start;
    for(let r=start;r<start+2;r++)for(let c=0;c<3;c++)cell(w,r,c,"");
    const result=parse(w);
    expect(result.errors).toEqual([]);
    expect(result.data.revisions).toEqual({drawings:[],submittals:[]});
  });
  it("maps missing-value errors to the actual single-sheet cell row without defaulting to zero",()=>{
    const w=completed(),row=block("Disciplines").start;
    cell(w,row,2,"");
    expect(parse(w).errors).toContainEqual({sheet:DAILY_SHEET,row:row+1,field:"disciplines",
      message:"disciplines.drawings.Civil.approved is required and must be a nonnegative integer"});
  });
  it("rejects pasted invalid selections and counts even if Excel validation is bypassed",()=>{
    const w=completed(),pending=block("Pending Days").start,discipline=block("Disciplines").start;
    cell(w,4,1,"Maybe");cell(w,pending,1,"Status A");cell(w,discipline,2,-1);
    const errors=parse(w).errors;
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({sheet:DAILY_SHEET,row:5,message:"Select Yes or No"}),
      expect.objectContaining({sheet:DAILY_SHEET,row:pending+1,message:expect.stringContaining("Unrecognized row labels")}),
      expect.objectContaining({sheet:DAILY_SHEET,row:discipline+1,message:"Enter a nonnegative whole number"}),
    ]));
  });
  it("rejects duplicate rows, revisions and missing sections rather than overwriting or silently dropping inputs",()=>{
    const w=completed(),section=block("Document Types"),revision=block("Revisions").start;
    cell(w,section.start+1,0,"Drawings");
    cell(w,revision+2,0,"Drawings");cell(w,revision+2,1,"rev 00");cell(w,revision+2,2,4);
    cell(w,block("Correspondence").heading,0,"Removed heading");
    const errors=parse(w).errors;
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({message:"Row is duplicated"}),
      expect.objectContaining({message:"Revision name is duplicated for this document type"}),
      expect.objectContaining({message:"Expected one Correspondence section"}),
    ]));
  });
  it("accepts inserted revision rows at the bottom and rejects workbooks mixing layouts",()=>{
    const w=completed(),r=block("Revisions").end+2;
    XLSX.utils.sheet_add_aoa(w.Sheets[DAILY_SHEET]!,[["Drawings","Extra revision",8]],{origin:{r,c:0}});
    expect((parse(w).data.revisions as any).drawings).toContainEqual({name:"Extra revision",value:8});
    XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([["Field","Description","Value"]]),"Report Data");
    expect(parse(w).errors[0]!.message).toContain("do not mix template layouts");
  });
});
