import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronsUpDown, X } from 'lucide-react';
import {
  useGetAuditPlanResendOptions, useResendAuditPlan,
  type AuditPlan, type AuditPlanResendUser,
} from '@workspace/api-client-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { auditUserLabel } from './audit-user-label';

export function parseResendAddresses(text: string): string[] {
  return [...new Set(text.split(/[,;\n]+/).map(value => value.trim()).filter(Boolean).map(value => value.toLowerCase()))];
}

export function resendAddressError(text: string, label: string): string | undefined {
  const invalid = parseResendAddresses(text).find(value =>
    value.length > 254 || !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(value)
    || value.startsWith('.') || value.includes('..') || value.includes('.@'),
  );
  return invalid ? `${label}: enter valid email addresses. Please correct "${invalid}".` : undefined;
}

export function availableResendUsers(
  users: AuditPlanResendUser[],
  toUsers: AuditPlanResendUser[],
  ccUsers: AuditPlanResendUser[],
): AuditPlanResendUser[] {
  const blockedIds = new Set([...toUsers, ...ccUsers].map(user => user.id));
  const blockedEmails = new Set([...toUsers, ...ccUsers].map(user => user.email.trim().toLowerCase()));
  return users.filter(user => !blockedIds.has(user.id) && !blockedEmails.has(user.email.trim().toLowerCase()));
}

function ResendUserPicker({
  id, label, placeholder, selected, available, loading, disabled, onAdd, onRemove,
}: {
  id: string;
  label: string;
  placeholder: string;
  selected: AuditPlanResendUser[];
  available: AuditPlanResendUser[];
  loading: boolean;
  disabled: boolean;
  onAdd: (user: AuditPlanResendUser) => void;
  onRemove: (userId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid={`${id}-selected`}>
          {selected.map(user => {
            const display = auditUserLabel(user.fullName, user.email);
            return (
              <Badge key={user.id} variant="secondary" className="max-w-full gap-1 py-1 pr-1 pl-2.5 font-normal">
                <span className="truncate">{display}</span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Remove ${display} from ${label}`}
                  onClick={() => onRemove(user.id)}
                  className="rounded-sm p-0.5 hover:bg-muted-foreground/20 disabled:opacity-50"
                >
                  <X className="size-3.5" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled || loading}
            className="w-full justify-between font-normal text-muted-foreground"
            data-testid={id}
          >
            <span className="truncate">
              {loading ? 'Loading QMS Audit users…' : placeholder}
            </span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
          <Command>
            <CommandInput placeholder="Search QMS Audit users by name or email…" />
            <CommandList>
              <CommandEmpty>No remaining QMS Audit users available.</CommandEmpty>
              <CommandGroup>
                {available.map(user => {
                  const display = auditUserLabel(user.fullName, user.email);
                  return (
                    <CommandItem
                      key={user.id}
                      value={`${user.fullName} ${user.email} ${user.id}`}
                      onSelect={() => {
                        onAdd(user);
                        setOpen(false);
                      }}
                    >
                      <span className="truncate">{display}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function ResendForAuditDialog({ plan, open, onOpenChange, onSent }: {
  plan?: AuditPlan; open: boolean; onOpenChange: (open: boolean) => void; onSent: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && plan && <ResendForm key={plan.id} plan={plan} onClose={() => onOpenChange(false)} onSent={onSent} />}
    </Dialog>
  );
}

function ResendForm({ plan, onClose, onSent }: { plan: AuditPlan; onClose: () => void; onSent: () => void }) {
  const options = useGetAuditPlanResendOptions(plan.id);
  const resend = useResendAuditPlan();
  const client = useQueryClient();
  const { toast } = useToast();
  const [requestId] = useState(() => crypto.randomUUID());
  const [toUsers, setToUsers] = useState<AuditPlanResendUser[]>([]);
  const [ccUsers, setCcUsers] = useState<AuditPlanResendUser[]>([]);
  const [subject, setSubject] = useState(`Audit Plan: ${plan.auditTitle}`);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const allUsers = options.data?.users ?? [];
  const remainingUsers = useMemo(
    () => availableResendUsers(allUsers, toUsers, ccUsers),
    [allUsers, toUsers, ccUsers],
  );

  const isAlreadySelected = (candidate: AuditPlanResendUser) => {
    const email = candidate.email.trim().toLowerCase();
    return [...toUsers, ...ccUsers].some(
      existing => existing.id === candidate.id || existing.email.trim().toLowerCase() === email,
    );
  };

  const addTo = (user: AuditPlanResendUser) => {
    if (isAlreadySelected(user)) return;
    setError('');
    setToUsers(current => [...current, user]);
  };

  const addCc = (user: AuditPlanResendUser) => {
    if (isAlreadySelected(user)) return;
    setError('');
    setCcUsers(current => [...current, user]);
  };

  const removeTo = (userId: string) => setToUsers(current => current.filter(user => user.id !== userId));
  const removeCc = (userId: string) => setCcUsers(current => current.filter(user => user.id !== userId));

  const send = () => {
    setError('');
    if (!toUsers.length) {
      setError('Select at least one To user.');
      return;
    }
    if (!subject.trim() || /[\r\n]/.test(subject)) {
      setError('Enter a subject on a single line.');
      return;
    }
    if (!message.trim()) {
      setError('Enter a message.');
      return;
    }
    resend.mutate({
      id: plan.id,
      data: {
        requestId,
        toEmails: toUsers.map(user => user.email.trim().toLowerCase()),
        ccEmails: ccUsers.map(user => user.email.trim().toLowerCase()),
        roleIds: [],
        subject: subject.trim(),
        message: message.trim(),
      },
    }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: ['/api/audit/plans'] });
        toast({
          title: 'Audit Plan email queued',
          description: 'One email with the Audit Plan PDF will be sent to all selected To and CC recipients.',
        });
        onSent();
        onClose();
      },
      onError: cause => {
        setError(cause instanceof Error ? cause.message : 'Unable to queue the email. Please try again.');
      },
    });
  };

  return (
    <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Resend for Audit</DialogTitle>
        <DialogDescription>
          Send the shared Audit Plan PDF to additional QMS Audit users in one email. Approval status and Audit Execution will not change.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {options.isError && (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <span>Unable to load QMS Audit users.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void options.refetch()}>Retry</Button>
          </div>
        )}
        <ResendUserPicker
          id="resend-to"
          label="To *"
          placeholder="Select QMS Audit users for To"
          selected={toUsers}
          available={remainingUsers}
          loading={options.isLoading}
          disabled={resend.isPending || options.isError}
          onAdd={addTo}
          onRemove={removeTo}
        />
        <ResendUserPicker
          id="resend-cc"
          label="CC"
          placeholder="Select QMS Audit users for CC (optional)"
          selected={ccUsers}
          available={remainingUsers}
          loading={options.isLoading}
          disabled={resend.isPending || options.isError}
          onAdd={addCc}
          onRemove={removeCc}
        />
        <p className="text-xs text-muted-foreground">
          Each QMS Audit user can be selected only once across To and CC.
        </p>
        <div className="space-y-1">
          <Label htmlFor="resend-subject">Subject *</Label>
          <Input
            id="resend-subject"
            maxLength={250}
            value={subject}
            disabled={resend.isPending}
            onChange={event => setSubject(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="resend-message">Message *</Label>
          <Textarea
            id="resend-message"
            rows={5}
            maxLength={10000}
            value={message}
            disabled={resend.isPending}
            onChange={event => setMessage(event.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Attachment: Audit Plan PDF. Duplicate addresses are removed; To takes priority over CC.
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="outline" disabled={resend.isPending} onClick={onClose}>Cancel</Button>
        <Button disabled={resend.isPending || options.isLoading} onClick={send}>
          {resend.isPending ? 'Queuing…' : 'Send'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
