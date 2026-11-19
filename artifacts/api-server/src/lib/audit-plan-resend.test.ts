import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(()=>({select:vi.fn(),update:vi.fn(),execute:vi.fn(),enqueue:vi.fn(),log:vi.fn()}));
vi.mock("@workspace/db", async original=>({
  ...await original<Record<string,unknown>>(),
  db:{select:mocks.select,transaction:async(callback:(tx:unknown)=>unknown)=>callback({
    select:mocks.select,update:mocks.update,execute:mocks.execute,
  })},
}));
vi.mock("./email-queue",()=>({enqueueEmail:mocks.enqueue}));
vi.mock("./workspace",async original=>({...await original<Record<string,unknown>>(),writeAuditLog:mocks.log}));
import { loadResendPlan, resendRoleOptions, resendSharedAuditPlan, selectedCirculationRoles, validateResendInput } from "./audit-plan-resend";
import type { AuditPlanResendInput } from "@workspace/api-zod";
const id = "11111111-1111-4111-8111-111111111111";
const newRole = "22222222-2222-4222-8222-222222222222";
const project = "33333333-3333-4333-8333-333333333333";
const data:AuditPlanResendInput = {
  requestId:id,toEmails:["outside@example.test"],ccEmails:["copy@example.test"],roleIds:[],
  subject:"Audit Plan",message:"Please review the attached plan.",
};
const plan = {id,organizationId:id,projectId:project,auditScheduleId:id,workflowState:"shared",
  status:JSON.stringify({circulationRoleIds:[id],informedRoleIds:[id],auditTitle:"Keep title",other:"Keep metadata"})};
function rows(value:unknown[]) {
  const builder:any = {from:()=>builder,where:()=>builder,innerJoin:()=>builder,orderBy:()=>builder,for:()=>builder,
    limit:()=>Promise.resolve(value),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(value).then(resolve)};
  mocks.select.mockReturnValueOnce(builder);
}
function setup(previous:unknown[] = []) {rows([plan]);rows([{workflowState:"approved"}]);rows(previous);}
const run = (patch:Partial<AuditPlanResendInput>={})=>resendSharedAuditPlan({
  organizationId:id,actorId:id,planId:id,data:{...data,...patch},context:{projectIds:[project]},
});
beforeEach(()=>{
  vi.clearAllMocks();
  mocks.update.mockReturnValue({set:vi.fn().mockReturnValue({where:vi.fn().mockResolvedValue([])})});
  mocks.enqueue.mockResolvedValue({queued:2});
});
describe("Audit Plan resend validation",()=>{
  it.each(["bad","a@","a@example","a..b@example.test","a@example.test\r\nBcc: victim@example.test","Name <a@example.test>"])(
    "rejects malformed or injected To addresses: %s", email=>{
      expect(()=>validateResendInput({...data,toEmails:[email]})).toThrow("To:");
    });
  it("validates CC, subject, message and the role-only To alternative",()=>{
    expect(()=>validateResendInput({...data,ccEmails:["wrong"]})).toThrow("CC:");
    expect(()=>validateResendInput({...data,subject:"a\nBcc:x"})).toThrow("single line");
    expect(()=>validateResendInput({...data,message:" "})).toThrow("message");
    expect(()=>validateResendInput({...data,toEmails:[]})).toThrow("To email");
    expect(()=>validateResendInput({...data,toEmails:[],roleIds:[newRole]})).not.toThrow();
  });
  it("excludes original, informed and resent roles from future choices",async()=>{
    const existing = {...plan,status:JSON.stringify({circulationRoleIds:[id],informedRoleIds:[id],resentRoleIds:[newRole]})};
    expect(selectedCirculationRoles(existing)).toEqual([id,newRole]);
    rows([{id,name:"Original"},{id:newRole,name:"Resent"},{id:project,name:"Available"}]);
    expect(await resendRoleOptions(id,existing as any)).toEqual([
      {id,name:"Original",alreadySelected:true},{id:newRole,name:"Resent",alreadySelected:true},{id:project,name:"Available",alreadySelected:false},
    ]);
  });
  it("rejects drafts and unapproved schedules",async()=>{
    rows([{...plan,workflowState:"draft"}]);
    await expect(loadResendPlan(id,id)).rejects.toThrow("already-shared");
    rows([plan]);rows([{workflowState:"submitted"}]);
    await expect(loadResendPlan(id,id)).rejects.toThrow("must be approved");
  });
});
describe("Audit Plan resend queue",()=>{
  it("queues one email with the existing PDF generator and leaves workflow and execution unchanged",async()=>{
    setup();
    expect(await run()).toEqual({queued:true,alreadyQueued:false});
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
    expect(mocks.enqueue).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({
      recipientIds:[],recipients:[{email:"outside@example.test",name:null}],
      ccRecipients:[{email:"copy@example.test",name:null}],subject:data.subject,text:data.message,
      context:expect.objectContaining({kind:"audit_plan_resend",emailReportRequests:[{
        selection:"audit_plan_pdf",eventType:"audit.audit_plan.send_for_audit",entityId:id,
      }]}),
    }));
    const update = mocks.update.mock.results[0].value.set.mock.calls[0][0];
    expect(update.workflowState).toBeUndefined();
    expect(JSON.parse(update.status)).toMatchObject({auditTitle:"Keep title",other:"Keep metadata"});
    expect(mocks.log).toHaveBeenCalledWith(expect.anything(),"audit",expect.objectContaining({action:"resend"}),{dispatch:false});
  });
  it("reuses a queued request after a lost response without another email",async()=>{
    setup();
    await run();
    const context = mocks.enqueue.mock.calls[0][1].context;
    mocks.enqueue.mockClear();mocks.update.mockClear();
    setup([{id,context}]);
    expect(await run()).toEqual({queued:true,alreadyQueued:true});
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not silently accept different content under an already queued request ID",async()=>{
    setup([{id,context:{requestFingerprint:"different-content"}}]);
    await expect(run({subject:"Changed subject"})).rejects.toThrow("different content");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
  it("rejects already selected or invalid roles before enqueueing",async()=>{
    setup();
    await expect(run({roleIds:[id]})).rejects.toThrow("already received");
    setup();rows([]);
    await expect(run({roleIds:[newRole]})).rejects.toThrow("active Audit");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
  it("uses only active assigned users in the audit scope and marks the new role selected",async()=>{
    setup();rows([{id:newRole}]);rows([
      {roleId:newRole,email:"role@example.test",name:"Role User",projectIds:[project],departmentIds:[],businessUnitIds:[]},
      {roleId:newRole,email:"wrong@example.test",name:"Other Project",projectIds:[id],departmentIds:[],businessUnitIds:[]},
    ]);
    await run({roleIds:[newRole]});
    expect(mocks.enqueue.mock.calls[0][1].recipients).toEqual([
      {email:"outside@example.test",name:null},{email:"role@example.test",name:"Role User"},
    ]);
    expect(JSON.parse(mocks.update.mock.results[0].value.set.mock.calls[0][0].status).resentRoleIds).toEqual([newRole]);
  });
  it("rejects roles with no eligible recipients without marking them selected",async()=>{
    setup();rows([{id:newRole}]);rows([]);
    await expect(run({roleIds:[newRole]})).rejects.toThrow("no active users");
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
