import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetAuditPlanResendOptions, useResendAuditPlan, type AuditPlan,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { SearchableSelectionList } from '@/components/ui/selection-search';
import { useToast } from '@/hooks/use-toast';

export function parseResendAddresses(text: string): string[] {
  return [...new Set(text.split(/[,;\n]+/).map(value=>value.trim()).filter(Boolean).map(value=>value.toLowerCase()))];
}
export function resendAddressError(text: string, label: string): string | undefined {
  const invalid = parseResendAddresses(text).find(value =>
    value.length>254 || !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(value)
    || value.startsWith('.') || value.includes('..') || value.includes('.@'),
  );
  return invalid ? `${label}: enter valid email addresses. Please correct "${invalid}".` : undefined;
}
export function ResendForAuditDialog({plan,open,onOpenChange,onSent}:{
  plan?:AuditPlan;open:boolean;onOpenChange:(open:boolean)=>void;onSent:()=>void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    {open&&plan&&<ResendForm key={plan.id} plan={plan} onClose={()=>onOpenChange(false)} onSent={onSent}/>}
  </Dialog>;
}
function ResendForm({plan,onClose,onSent}:{plan:AuditPlan;onClose:()=>void;onSent:()=>void}) {
  const options = useGetAuditPlanResendOptions(plan.id, {query:{queryKey:['/api/audit/plans',plan.id,'resend-options'],staleTime:0,refetchOnMount:'always'}});
  const resend = useResendAuditPlan();
  const client = useQueryClient();
  const {toast} = useToast();
  const [requestId] = useState(()=>crypto.randomUUID());
  const [to,setTo] = useState('');
  const [cc,setCc] = useState('');
  const [subject,setSubject] = useState(`Audit Plan: ${plan.auditTitle}`);
  const [message,setMessage] = useState('');
  const [roleIds,setRoleIds] = useState<string[]>([]);
  const [error,setError] = useState('');
  const [submitted,setSubmitted] = useState(false);
  const toError = resendAddressError(to,'To');
  const ccError = resendAddressError(cc,'CC');
  const send = () => {
    setSubmitted(true);
    setError('');
    if (toError||ccError) return;
    if (!parseResendAddresses(to).length&&!roleIds.length) {setError('Enter at least one To email address or select a new circulation role.');return;}
    if (roleIds.some(id=>!options.data?.roles.some(role=>role.id===id&&!role.alreadySelected))) {
      setError('A selected circulation role is no longer available or has already been selected. Remove it and choose another role.');
      return;
    }
    if (!subject.trim()||/[\r\n]/.test(subject)) {setError('Enter a subject on a single line.');return;}
    if (!message.trim()) {setError('Enter a message.');return;}
    resend.mutate({id:plan.id,data:{
      requestId,toEmails:parseResendAddresses(to),ccEmails:parseResendAddresses(cc),roleIds,
      subject:subject.trim(),message:message.trim(),
    }},{
      onSuccess:()=>{
        void client.invalidateQueries({queryKey:['/api/audit/plans']});
        void options.refetch();
        toast({title:'Audit Plan email queued',description:'One email with the Audit Plan PDF will be sent to all selected To and CC recipients.'});
        onSent(); onClose();
      },
      onError:(cause)=>{
        setError(cause instanceof Error?cause.message:'Unable to queue the email. Please try again.');
        void options.refetch();
      },
    });
  };
  return <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
    <DialogHeader><DialogTitle>Resend for Audit</DialogTitle>
      <DialogDescription>Send the shared Audit Plan PDF to additional recipients in one email. Approval status and Audit Execution will not change.</DialogDescription>
    </DialogHeader>
    <div className="space-y-4">
      <div className="space-y-1"><Label htmlFor="resend-to">To</Label>
        <Input id="resend-to" inputMode="email" value={to} disabled={resend.isPending} onChange={event=>setTo(event.target.value)}
          placeholder="name@example.com, another@example.com" aria-invalid={submitted&&!!toError} aria-describedby={submitted&&toError?'resend-to-error':undefined}/>
        <p className="text-xs text-muted-foreground">Separate email addresses with commas or semicolons, or select circulation roles below.</p>
        {submitted&&toError&&<p id="resend-to-error" role="alert" className="text-sm text-destructive">{toError}</p>}
      </div>
      <div className="space-y-1"><Label htmlFor="resend-cc">CC</Label>
        <Input id="resend-cc" inputMode="email" value={cc} disabled={resend.isPending} onChange={event=>setCc(event.target.value)}
          placeholder="Optional CC addresses" aria-invalid={submitted&&!!ccError} aria-describedby={submitted&&ccError?'resend-cc-error':undefined}/>
        {submitted&&ccError&&<p id="resend-cc-error" role="alert" className="text-sm text-destructive">{ccError}</p>}
      </div>
      <div className="space-y-2"><Label>Additional Audit Plan Circulation roles</Label>
        <p className="text-xs text-muted-foreground">Role recipients are added to To. Previously selected circulation roles cannot be selected again.</p>
        {options.isLoading&&<p>Loading circulation roles…</p>}
        {options.error&&<p role="alert" className="text-sm text-destructive">Unable to load circulation roles. <button type="button" className="underline" onClick={()=>void options.refetch()}>Try again</button></p>}
        <SearchableSelectionList label="Search circulation roles">
          {(options.data?.roles??[]).map(role=><label key={role.id} className={`flex items-center gap-2 rounded-md border p-2 text-sm ${role.alreadySelected?'text-muted-foreground':'cursor-pointer'}`}>
            <input type="checkbox" disabled={(role.alreadySelected&&!roleIds.includes(role.id))||resend.isPending} checked={roleIds.includes(role.id)}
              onChange={event=>setRoleIds(ids=>event.target.checked?[...ids,role.id]:ids.filter(id=>id!==role.id))}/>
            {role.name}{role.alreadySelected&&<span className="ml-auto text-xs">Already selected</span>}
          </label>)}
        </SearchableSelectionList>
      </div>
      <div className="space-y-1"><Label htmlFor="resend-subject">Subject *</Label><Input id="resend-subject" maxLength={250}
        value={subject} disabled={resend.isPending} onChange={event=>setSubject(event.target.value)}/></div>
      <div className="space-y-1"><Label htmlFor="resend-message">Message *</Label><Textarea id="resend-message" rows={5} maxLength={10000}
        value={message} disabled={resend.isPending} onChange={event=>setMessage(event.target.value)}/></div>
      <p className="text-xs text-muted-foreground">Attachment: Audit Plan PDF. Duplicate addresses are removed; To takes priority over CC.</p>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
    <DialogFooter>
      <Button variant="outline" disabled={resend.isPending} onClick={onClose}>Cancel</Button>
      <Button disabled={resend.isPending||options.isLoading||!!options.error} onClick={send}>{resend.isPending?'Queuing…':'Send'}</Button>
    </DialogFooter>
  </DialogContent>;
}
