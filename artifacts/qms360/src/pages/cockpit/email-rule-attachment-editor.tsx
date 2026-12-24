import { emailReportOptions, requiredEmailReportSelections } from '@workspace/field-controls';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { Label } from '@/components/ui/label';

export function EmailRuleAttachmentEditor({ eventType, value, onChange }: {
  eventType: string; value: string[]; onChange: (value: string[]) => void;
}) {
  const options = emailReportOptions(eventType);
  const required = requiredEmailReportSelections(eventType);
  const selectedValues = new Set([...value, ...required]);
  const selected = options.filter(option => selectedValues.has(option.value));
  return <div className="mt-4 space-y-2">
    <Label htmlFor="email-rule-report-attachment">{required.length ? 'Attachments' : 'Attachment (optional)'}</Label>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" id="email-rule-report-attachment" aria-label="Attachment"
          className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span>{selected.length ? selected.map(option => option.label).join(', ') : 'No attachment'}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-64 overflow-y-auto">
        <DropdownMenuCheckboxItem checked={!selected.length} disabled={required.length > 0}
          onCheckedChange={() => onChange([])} onSelect={event => event.preventDefault()}>
          No attachment
        </DropdownMenuCheckboxItem>
        {options.length > 0 && <DropdownMenuSeparator />}
        {options.map(option => <DropdownMenuCheckboxItem key={option.value}
          checked={selectedValues.has(option.value)} disabled={required.includes(option.value)}
          onSelect={event => event.preventDefault()}
          onCheckedChange={checked => onChange(checked ? [...new Set([...value, option.value])] : value.filter(item => item !== option.value))}>
          {option.label}{required.includes(option.value) ? ' (required)' : ''}
        </DropdownMenuCheckboxItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
    <p className="text-xs text-muted-foreground">{required.length
      ? 'The Audit Plan, Attendance Register, Additional Documents and Audit Checklist are always attached. You can also select the Audit Report PDF or PowerPoint.'
      : options.length
      ? 'Select one or more attachments. Selected reports and files are attached to the same email. No attachment clears the selection.'
      : eventType ? 'This event has no standalone attachment. Its email will be sent without an attachment.'
        : 'Select an event to see its available attachments.'}</p>
  </div>;
}
