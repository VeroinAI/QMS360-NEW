import { AuditReports } from "./audit-reports";
import { formatDate, formatDateTime } from '@workspace/spreadsheet-dates';
import { confirmedWorkflowMutation, workflowConfirmationMessage } from "@/lib/workflow-confirmation";
import { responseFieldLabels } from "@/lib/response-field-labels";
import { activitiesForAuditTypes, defaultPlanActivities, newPlanActivity, pruneActivityAuditees, selectPlanActivity } from "@/lib/audit-plan-activities";
import { activityAuditeeIds, withActivityAuditees } from "@/lib/audit-activity-defaults";
import { ActivityMultiSelect } from "./activity-role-fields";
import { auditTeamLeadLabel } from "./team-lead-label";
import { auditUserLabel } from "./audit-user-label";
import { ScheduleActivityButton } from "./schedule-activity";
import { AuditOverviewReferences } from "./overview-references";
import {
  duplicateAuditPlanActivitySections, getAuditPlanDateRange,
  hasAuditActivityAuditeeSelection, isRepeatableAuditPlanActivity, meetingDateError,
} from "@workspace/field-controls";
import { appendChecklistEvidence, uploadChecklistEvidence, type PendingChecklistEvidence } from "./checklist-evidence-uploads";
import { CarRegister, CarResponseDialog, CarReviewDialog } from "./car-register";
import { CarApprovalDetails } from "./car-approval-details";
import { PlanDateTimeField } from "./plan-date-time-field";
import { ResendForAuditDialog } from "./resend-for-audit-dialog";
import { PlanSelection } from "./plan-selection";
import { AuditPlanAuditMethodsItem, AuditPlanAuditCriteriaItem } from "@workspace/api-client-react";
import { MeetingHeldAt } from "./meeting-held-at";
import { availablePlanSchedules, buildPlanRow, EMPTY_PLAN_FILTERS, filterPlanRows, type PlanFilters } from "./plan-register";
import { buildExecutionRow, EMPTY_EXECUTION_FILTERS, filterExecutionRows, hasMissingSummaries, type ExecutionFilters } from "./execution-register";
import { ExecutionRegisterFilters, ExecutionRegisterTable, useExecutionRegister } from "./execution-register-view";
import { PlanRegisterFilters, PlanRegisterTable, usePlanRegister } from "./plan-register-view";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Redirect, Route, Switch, useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useGetAuditPlanNumberPreview,
  getGetAuditPlanNumberPreviewQueryKey,
  customFetch,
  useCloseCorrectiveActionReport,
  useConfirmAuditEvidence,
  useCreateAuditEvidenceIntent,
  useCreateAuditChecklistItem,
  useEditAuditChecklistItem,
  useDeleteAuditChecklistItem,
  useCreateAuditPlan,
  useCreateAuditSchedule,
  useDeleteAuditPlan,
  useDeleteAuditProgramme,
  useDeleteAuditSchedule,
  useGetAudit,
  getGetAuditQueryKey,
  useGetAuditSchedule,
  getGetAuditScheduleQueryKey,
  useGetCorrectiveActionReport,
  getGetCorrectiveActionReportQueryKey,
  useGetAuditDashboard,
  useGetAuditPlan,
  getGetAuditPlanQueryKey,
  useGetAuditPlanOptions,
  getGetAuditPlanOptionsQueryKey,
  useListAuditTeamLeads,
  useListAuditMeetingAttendees,
  useListAuditProcessProductOwners,
  listAuditProcessProductOwners,
  useGetAuditProgramme,
  getGetAuditProgrammeQueryKey,
  getListAuditProgrammesQueryKey,
  getAuditProgrammeSignatories,
  getMasterDataLov,
  listAuditSchedules,
  listAuditProgrammes,
  listPlatformProjects,
  useListAuditEvidence,
  getListAuditEvidenceQueryKey,
  useListAuditPlanNotificationRoles,
  useListAuditPlans,
  useListAuditMyActions,
  useListAuditSchedules,
  useListAuditProgrammes,
  useCreateAuditProgramme,
  useSubmitAuditProgramme,
  useReviewAuditProgramme,
  useWithdrawAuditProgramme,
  useListAudits,
  useListCorrectiveActionReports,
  useListPlatformProjects,
  useCancelCarExtension,
  useRequestCarExtension,
  useRecordAuditScheduleFeasibility,
  useReviewAuditSchedule,
  useReviewCarExtension,
  useReviewCorrectiveActionReport,
  useSendAuditPlanForExecution,
  useSubmitCorrectiveActionReport,
  useUpdateAuditChecklist,
  useUpdateAuditClosingMeeting,
  useUpdateAuditOpeningMeeting,
  useUpdateAuditPlan,
  useUpdateCorrectiveActionReport,
  useUpdateAuditSchedule,
  useUpdateAuditProgrammeTeamLeads,
} from "@workspace/api-client-react";
import type {
  AuditPlan,
  AuditPlanActivity,
  AuditProgramme,
  AuditProgrammePage,
  AuditSchedule,
  ChecklistItem,
  CorrectiveActionReport,
  MeetingMinutes,
} from "@workspace/api-client-react";
import { eligiblePlanAudits, loadPlanOptionPages } from "./plan-schedule-options";
import { refreshAuditScheduleQueries } from "./schedule-query-refresh";
import { ScheduleRegisterFilters, ScheduleRegisterTable, useScheduleRegister } from "./schedule-register-view";
import { EMPTY_FILTERS, filterSchedules, paginate, type RegisterFilters } from "./schedule-register";
import { submissionDefaultMemo, submissionMemoContent, submissionMemoDefaults, type ProgrammeSubmission } from "./submission-memo-defaults";
import { auditTeamWithoutLead, withoutAuditTeam } from "./audit-plan-team";
import { useParticipantConnectivity } from "./use-participant-connectivity";
import { eligibleParticipantOptions } from "./participant-options";
import { useParticipantNames } from "./use-participant-names";
import { useGetPlatformAuditMemoDefaults, getGetPlatformAuditMemoDefaultsQueryKey } from "@workspace/api-client-react";
import { parseSpreadsheetDate } from "@workspace/spreadsheet-dates";
import { importDateOptions } from "@/lib/import-date-options";
import { auditPlanDateErrors, datedActivities, plannedDate, checklistDeletionBlockReason } from "@workspace/field-controls";
import {
  AlertTriangle, ArrowLeft, CalendarDays, CalendarPlus, CheckCircle2, ChevronDown, ClipboardCheck,
  Download, Eye, FileText, FolderOpen, Pencil, Plus, Search, Send, ShieldCheck,
  Check, Info, Trash2, Upload, XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useGetAuditEscalations } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { meetingAttendeeLabel } from "@/lib/meeting-attendees";
import { NotRepresentedClosingAttendees } from "./not-represented-closing-attendees";
import { AdditionalDocumentSections } from "./additional-document-sections";
import { AuditAttachments } from "./audit-attachments";
import { AttendanceRegisterButton, MarkCompleteButton, ReportButton } from "./audit-complete";
import { AuditReportDetailsEditor } from "./audit-report-details";
import { AuditReportPage } from "./audit-report-view";
import * as XLSX from "xlsx";
import { downloadScheduleWorkbook, resolveScheduleProject, scheduleCategoryLinkError, scheduleFieldForHeader } from "./schedule-workbook";
import { checklistFindings, findingConflictsWithAnswer, findingsForAnswer } from "./checklist-workbook";
import { ChecklistGroupTabs, ChecklistYesNoNaSelect, ImportChecklistDialog, YES_NO_NA_OPTIONS, type MasterChecklistItem } from "./checklist-master-import";
import { AuditPlanDownload } from "./audit-plan-download";
import { FindingsGrid } from "./finding-items";
import { useLov, withLegacyOption } from "@/lib/use-lov";
import { categoryOptionsForAuditType } from "./audit-category-options";
import { useFieldAccess } from "@/lib/use-field-access";
import { useAuditCapabilities } from "@/lib/use-audit-capabilities";
import { useGetAuditPlanSourceSchedule, getGetAuditPlanSourceScheduleQueryKey } from "@workspace/api-client-react";
import { useFieldControls } from "@/lib/field-controls";
import {
  cacheAuditPlanContext,
  queueAuditPlan,
  listQueuedAuditPlans,
  readAuditPlanContext,
  syncQueuedAuditPlans,
  type AuditPlanOfflineContext,
  type QueuedAuditPlan,
} from "@/lib/pwa";

import { SearchableSelectionList } from '@/components/ui/selection-search';

const PAGE_SIZE = 10;
const date = (value?: string | null) => value ? formatDate(value) : "—";
const errorText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";
type ProgrammeRange = { fromDate: string; toDate: string };
function scheduleDateErrors(form: Pick<AuditSchedule, "plannedStartDate" | "plannedEndDate">, parentRange?: ProgrammeRange) {
  const dateOnly = (value: string) => {
    const day = value.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
    const parsed = new Date(`${day}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : "";
  };
  const from = dateOnly(form.plannedStartDate ?? "");
  const to = dateOnly(form.plannedEndDate ?? "");
  const parentFrom = parentRange?.fromDate.slice(0, 10);
  const parentTo = parentRange?.toDate.slice(0, 10);
  const errors: Record<string, string> = {};
  if (from && to && to < from) errors.plannedEndDate = "To Date must be on or after From Date.";
  if (parentFrom && from && from < parentFrom) {
    errors.plannedStartDate = `From Date must be on or after ${formatDate(parentFrom)}.`;
  } else if (parentTo && from && from > parentTo) {
    errors.plannedStartDate = `From Date must be on or before ${formatDate(parentTo)}.`;
  }
  if (parentFrom && to && to < parentFrom) {
    errors.plannedEndDate = `To Date must be on or after ${formatDate(parentFrom)}.`;
  } else if (parentTo && to && to > parentTo) {
    errors.plannedEndDate = `To Date must be on or before ${formatDate(parentTo)}.`;
  }
  return errors;
}
const PROCESS_AUDIT_TYPE = "Quality Internal Process Audit";
const PRODUCT_AUDIT_TYPE = "Quality Internal Product Audit";
type ProgrammeSignatory = {
  userId: string;
  name: string;
  designation: string | null;
  role: string;
  signatureDataUrl: string | null;
};
export type ProgrammeSignatories = {
  preparedBy: ProgrammeSignatory | null;
  reviewedBy: ProgrammeSignatory[];
  approvedBy: ProgrammeSignatory | null;
};
const programmeTimeline = (year: number) => {
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const isoYearStart = (isoYear: number) => {
    const januaryFourth = new Date(Date.UTC(isoYear, 0, 4));
    const daysSinceMonday = (januaryFourth.getUTCDay() + 6) % 7;
    return Date.UTC(isoYear, 0, 4 - daysSinceMonday);
  };
  const startTime = isoYearStart(year);
  const endTime = isoYearStart(year + 1);
  const totalSlots = Math.round((endTime - startTime) / weekMs);
  const labels = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthBoundary = (month: number) => Math.max(0, Math.min(totalSlots, (Date.UTC(year, month, 1) - startTime) / weekMs));
  const monthStartSlots = labels.map((_, index) => index === 0 ? 0 : monthBoundary(index));
  const months = labels.map((label, index) => {
    const startSlot = monthStartSlots[index];
    const endSlot = index === labels.length - 1 ? totalSlots : monthBoundary(index + 1);
    return { label, weeks: endSlot - startSlot };
  });
  const weekNumbers = Array.from({ length: totalSlots }, (_, index) => index + 1);
  return { months, monthStartSlots, totalSlots, weekNumbers, startTime, weekMs };
};
const programmeTimelinePosition = (
  value: string | null | undefined,
  year: number,
  end: boolean,
  timeline: ReturnType<typeof programmeTimeline>,
) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.slice(0, 10) ?? "");
  if (!match) return 0;
  const parsed = { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
  const dateTime = Date.UTC(parsed.year, parsed.month, parsed.day);
  if (dateTime < timeline.startTime) return 0;
  if (dateTime >= timeline.startTime + timeline.totalSlots * timeline.weekMs) return timeline.totalSlots;
  return (dateTime - timeline.startTime + (end ? 24 * 60 * 60 * 1000 : 0)) / timeline.weekMs;
};
const stableScheduleId = async (parentId: string, row: Record<string, unknown>) => {
  const input = new TextEncoder().encode(`${parentId}\n${JSON.stringify(row)}`);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
const programmeLogoJpegBase64 = "/9j/4AAQSkZJRgABAQIASwBLAAD/2wBDAAcFBQYFBAcGBgYIBwcICxILCwoKCxYPEA0SGhYbGhkWGRgcICgiHB4mHhgZIzAkJiorLS4tGyIyNTEsNSgsLSz/2wBDAQcICAsJCxULCxUsHRkdLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCz/wAARCAA7ALQDASIAAhEBAxEB/8QAHAAAAgMBAQEBAAAAAAAAAAAAAAcFBggEAQMC/8QAOxAAAQMEAAQEBAQEAwkAAAAAAQIDBAAFBhEHEiExE0FRYRQicYEjMkKRFaGxwQgkUhc1NnN0srPR4f/EABkBAQEBAQEBAAAAAAAAAAAAAAADBAIBBf/EACERAAICAgIDAAMAAAAAAAAAAAABAgMEERIhEzFBIlGB/9oADAMBAAIRAxEAPwDSNFFeE6oD2ioC3Zhbbtk0iywHDIditlx5xP5EdQOXfmetVPizxElYmwxb7ZpM6UkrLh6+GnetgepP9KpCqU5KCXZ0otvQy6Ky3b+LOXwpzb7l3dloSdlp0ApUPToK0PieSt5Tisa7stlBdBCm9/lUDoiq3Y06ltnUq3EnaKr+L5lbMpaeERZRIjLKHmF9FIIOvuKsFZ2mnpnDWvYUUUss8vt7uWZRcWxm4uQpTMdyTIcRr/TtKT0+n714eDNopdW7LJ1y4KTbqJK0XSHGdbdc6cyXUdN/XsfvUzw0uc274RFmXCQuTIX+ZxetnoKAtlFLnJJ1+vfEtrGbTd3LQwxD+KedbSCpezrXX7V+FWrMLVfIDsLLDd43iaksyihOk78tDv3oBk0Um15bfRC4hLFze5ra+UxD0/BHiEaHT0q3Ytn9kXilsVc79GM5UdBe8RYCufXXfvQF2opecPcqlScFu15usxcsRJDxStWvyJGwBVPxzNsoi3mx3i83Bx603x91oMkAJa+bQI+9APOiq9ktlul38BdvyGTaEtg8/gpSQvfmdjypdYpLye95+uLAyibOs1uWPiX3UpCXSP0jQ86Ac1FFFAFFFFAFKzjNnT9ghNWe2veHMlpKnVp7tt9unuf7U06yLm0+Vcc0urkt4urbkuNJJ8kpUQB+1bMOpWT2/SLVR5S7LbwOvbNuzZ6NJcCBPZ8NJUe6wdj9+tWrjvir0uJFyGMkr+GT4L4A7I2SFfYk/vSNadWy6l1tRQtBCkqB6g1ovCcquub4uiM9ACDylp+U4jmbWNa2B5k1ryIuqxXR/pSacXyRn61WidepyIdujLkPrPRKR29z6CtOYnaGsD4eIZmPJBjNqffWT0Cj1P8A6rotllseC2nliMIQo/q1+I8r0HmfpVE4wPXqTgzc15RhRnH0oVEA+Yg71zH7dqjO55MlBdLZw5c3r4KCBkc605Mq8wHVNPF5TugeigVElJ9q1Vi2Qxcnx+Pc4qgUupHOkH8ivNJrH1O7/D5cllq721StpSUPpHpv5T/QVozak6+a+HdsVrY6Fq5W1K9Buk/ieOZVdMlvWUNyUWp+U+ppAksFSi2D016DtTefeDEZ14jYbSVa+g3UVimRNZVjka7sMqZbkc2kKOyNKKf7V8YyipYsl+sLmaWJ5l2WxcIa32nWmyG1ukbISPI9SNe1deFZnc8Yxli2PYldHltd1pRoHoB/argzxLtyrVerg8ythq0P/Dr5lDbitkDX7VEHjDyt+MvF7kmOBzF0j5QPWgOKfNu1sz2FmTVhlyIU63JZfaQnbjB3vqPXtUHc7avJMstS8cx24wGm5IelSHwpAV8wPYn60x5HEK3NyMfQw2qS3fV8jTiFDSDvXX71aZDwjxXXiNhtBWR66G6ASq7LczD4kJECRuZIKmByH8UeIo/L61dMRwSwrw61qn2KMZZjI8UuNfNza6796jI/GVMpnxmMYuTrJJAcQAUnXvUvL4nW2PhKckaYW+yXQytpKgFIUfI/SgF6xbrzG4WyrDFt0ht+53VTWg2RyNbG1H27VMZHw4yM4O3CF0jyW7UgORmWo/KvmSOwPrVpzDiZExBUBMiC6/8AGs+MnkUByj3qUu2ZwrbhIyZCDJilCFhKFDZCjrvQCwu2SZXNwSz2du23BlxaPDnPoaJc5UnWh9R1q1Ynk8GzRIdmt+LXaO0VJQXFsa2SdFSj/OpO6cS4NtsdqnJhPSX7o2HWYrZBc5dd657JxSYud9i2uZZ5drdlHlaVI6BR9BQF9ooooAooooArHeUf8XXj/rXv/IqtiVnnjXhybNem7xCYCIc3Yc5R0S7skk/Xv+9b8GajNxf0tS9PQrk6KhvtvrWprTeoce2wbHjaGZUhthBUEn8NhJH5lkeft3NZYpn4PxBt2DYM8luKuTdZb6lAa5UaAAG1ensK25lbnFa7LWR2uh1mLDtCRcrtLD0pPZ1zoEk+SE+Xp060nONGVXK4vRrWqA9Dt3R9CnU6U8eoB15Aeneq3B4l3gZtGv1xeVKQ2vqx+hKD0ISPI686eGUWq3cRuHqnoZQ4XGvHiukdUqHl7ehrGq3jTjKxbJJeNpyMuU4P8PcdZvN4k6/DSwhv7lW/7UoShQcLfKecHl5fPdad4T4i5iuJalACZNUH3Rr8g18qft/etmbNKrX7K2y/EuFx/wB1S/8Akr/7TSn4ZwcyewG3rtN1tseES54aHmVKWPnVvZHvum88hLrC21jaFgpI9jXBY7Xb7HbWrZbUBqMzzcjfNza2dn+Zr4ZjEBp5GJ3pMtaVkZEx8QpI0k/n2fpun3d5EEY7NPjM+D8Mv9Q5dcprlGF4+1AuEVcFBj3FzxZCVqJCl779e1Rn+yjE+xt7pR/oMhfL+26AU+PFSInDounlT/EXSkq7BPiD/wC0/Z77TlrlpQ6hZ8FfQKB/SaibrguOXaLCiSoCSzBSRHbQso5B7aNfiy4TjtlmOu26OUPOtKZXt5SvlPcaJ9hQEVwhdZRw1gBbqEkLd7qA/WaWN55Tw2yhTRBYVf8A8Mjtrr2pqp4WYgn5EwVgEn5RIXr36bqSewrHHMeTYVQW0W9Kw74SVFO1epPc0BRMzhM3LPsJhSUc7MiKW1j1BGqrV0kP47hWTYNcHeZUJaH4SldPEaKwTr+v707JGM2uZdIFxejc0m3Dljr5j8g+nnXLkGDWDJ5bUm6wRIdaTyJUFlJ16dO9ALrGXG05vhBeUlKP4GQkq6DfWpTKb7c4uWWZq52e1TGXp/hw1odKnUDmHza8jrVXCfgmPXK3Q4Uq3pW1BTyMELIU2n0Ch1rnteAYxZ7o3OjQ/wDNsH5FuvKWUE+mz0oC1UUUUAUUUUAVw3izwr5bHrfPZS9HeTpST5e49DXdRRPXaBni4cGJ1vzKDDQpcm0SngFSEjq2nqSFfYd/eujjdjX8MctMmDG8K2tMGOEoT8ragSev13/Kn9XwlRI81hUeUyh9lY0pC07B+1bI5c+SlLvRVWvabMYJSpawlCSpSjoADZNaj4YWqXZuG8GPNbUl4hbvhK7pCiSBXNjOLWONkdyeZtcZDjDoDauT8n0q9jtVMrI8iUUj2yfLoUmC8JUou7l/v7WnS+p1iH0IR8xIKvU+1NwDVCa9rHOyVj3Im5OXbPlLLiYbxa6uBBKPrrpSost1ft1zs015m8LeWlz+JJMFXKlRTvSdJ7c9NyipnIrpl8evGSXFEty/R7QW2/h0NQVaUr9WwUnz1XRbMrlW/KHEPLvs20qjb55EFXMl3m7DSR01TJrwgFJB6g0ArbRf7ki9NXq5xbi7HcTLZYKYylFKS4ktgpA6dAe9cFqu0q33C03LwbuqS86s3FBt55UpVsnl0nfcJ86bkVhqNHDTLaW20k6SkaAr7UAvLAmVIv8AAmfCym2HbhPdHitqSQhSU8pIPbejrdc+cypaspcix2S+lqKxJKWW+Z3SZCebWupGt9KZdVmzxGBnN7leEnxyG0c/ny8oOvpQEJkmYOTF25q2ovUVsyP8041BWFBvlPbaT56qDsuU32Lcba7McvkhlbryZbbsJRCWxvwyNJ3vtum7RQCzvOUSY7vxlok32Q+HkLMJ6Erwy2VaUB8uxob11qPvSpl7vs+fCg3AR1yrYlPiMLQTyOK5zo+QBGzTX8Br4zx/DT4vJyc+uut71uvrQBRRRQBRRRQH/9k=";
const ascii85Encode = (bytes: Uint8Array) => {
  let encoded = "";
  for (let offset = 0; offset < bytes.length; offset += 4) {
    const remaining = Math.min(4, bytes.length - offset);
    let value = 0;
    for (let index = 0; index < 4; index += 1) value = value * 256 + (index < remaining ? bytes[offset + index] : 0);
    if (remaining === 4 && value === 0) {
      encoded += "z";
      continue;
    }
    const chars = Array(5);
    for (let index = 4; index >= 0; index -= 1) {
      chars[index] = String.fromCharCode((value % 85) + 33);
      value = Math.floor(value / 85);
    }
    encoded += chars.join("").slice(0, remaining + 1);
  }
  return `${encoded}~>`;
};
export const buildProgrammePdf = (rows: AuditSchedule[], auditTitle: string, signatories?: ProgrammeSignatories) => {
  const year = rows[0]?.year ?? new Date().getFullYear();
  const timeline = programmeTimeline(year);
  const fixedHeaders = [
    "Business Category", "Department / Project", "Process Owner", "Audit Number / Site Visit No",
    "QA/QC Reference", "QA/QC Scope", "QA/QC Clauses",
  ];
  const pageWidth = 1684;
  const pageHeight = 1191;
  const margin = 18;
  const titleHeight = 44;
  const headerHeight = 42;
  const signatureFooterHeight = signatories
    ? Math.max(112, 30 + (signatories.reviewedBy?.length ?? 0) * 62)
    : 0;
  const minimumRowHeight = 34;
  const fixedWidths = [105, 135, 100, 120, 105, 180, 130];
  const remarksWidth = 130;
  const fixedWidth = fixedWidths.reduce((sum, width) => sum + width, 0);
  const timelineWidth = pageWidth - margin * 2 - fixedWidth - remarksWidth;
  const weekWidth = timelineWidth / timeline.totalSlots;
  const escapePdf = (value: string) => value
    .normalize("NFKD")
    .replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")
    .replace(/\u2013/g, "\\226").replace(/\u2014/g, "\\227")
    .replace(/\u2018/g, "\\221").replace(/\u2019/g, "\\222")
    .replace(/\u201c/g, "\\223").replace(/\u201d/g, "\\224")
    .replace(/\u2022/g, "\\225").replace(/\u2026/g, "\\205")
    .replace(/[^\x20-\x7E]/g, "");
  const text = (value: unknown, x: number, y: number, size = 5.5, bold = false) =>
    `0 0 0 rg BT /${bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdf(String(value ?? ""))}) Tj ET\n`;
  const centeredText = (value: unknown, x: number, y: number, width: number, size = 5, bold = false) => {
    const raw = escapePdf(String(value ?? "").trim());
    const estimatedWidth = raw.length * size * 0.52;
    return text(raw, x + Math.max(1, (width - estimatedWidth) / 2), y, size, bold);
  };
  const wrapText = (value: unknown, width: number, size = 5) => {
    const maxCharacters = Math.max(1, Math.floor((width - 6) / (size * 0.52)));
    const lines: string[] = [];
    String(value ?? "").trim().split(/\r?\n/).forEach(paragraph => {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        if (lines.length > 0) lines.push("");
        return;
      }
      let line = "";
      words.forEach(word => {
        const chunks = word.length > maxCharacters
          ? word.match(new RegExp(`.{1,${maxCharacters}}`, "g")) ?? [word]
          : [word];
        chunks.forEach(chunk => {
          const candidate = line ? `${line} ${chunk}` : chunk;
          if (candidate.length <= maxCharacters) {
            line = candidate;
          } else {
            if (line) lines.push(line);
            line = chunk;
          }
        });
      });
      if (line) lines.push(line);
    });
    return lines.length > 0 ? lines : [""];
  };
  const wrappedText = (value: unknown, x: number, y: number, width: number, height: number, size = 5) => {
    const lines = wrapText(value, width, size);
    const lineHeight = size + 2;
    const firstBaseline = y + height / 2 + ((lines.length - 1) * lineHeight) / 2 - size * 0.35;
    return lines.map((line, index) => text(line, x + 3, firstBaseline - index * lineHeight, size)).join("");
  };
  const rect = (x: number, y: number, width: number, height: number, fill?: [number, number, number]) =>
    `${fill ? `${fill.join(" ")} rg ${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f\n` : ""}0.45 G 0.35 w ${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re S\n`;
  const preparedRows = rows.map((item, index) => {
    const values = [
      item.auditCategory, item.departmentProject, item.processProductOwner, item.auditNumber,
      item.qaqcReference, item.qaqcScope, item.qaqcClauses,
    ];
    const lineCount = Math.max(
      ...values.map((value, valueIndex) => wrapText(value, fixedWidths[valueIndex], 5).length),
      wrapText(item.remarks, remarksWidth, 5).length,
    );
    return { item, index, values, height: Math.max(minimumRowHeight, lineCount * 7 + 10) };
  });
  const tableTop = pageHeight - margin - titleHeight;
  const headerBottom = tableTop - headerHeight;
  const availableRowHeight = headerBottom - margin;
  const rowPages: typeof preparedRows[] = [];
  preparedRows.forEach(row => {
    const currentPage = rowPages.at(-1);
    const currentHeight = currentPage?.reduce((sum, item) => sum + item.height, 0) ?? 0;
    if (!currentPage || (currentPage.length > 0 && currentHeight + row.height > availableRowHeight)) rowPages.push([row]);
    else currentPage.push(row);
  });
  if (rowPages.length === 0) rowPages.push([]);
  if (signatories) {
    const lastPage = rowPages.at(-1)!;
    const footerRowCapacity = availableRowHeight - signatureFooterHeight;
    let lastPageHeight = lastPage.reduce((sum, item) => sum + item.height, 0);
    const movedRows: typeof preparedRows = [];
    while (lastPage.length > 0 && lastPageHeight > footerRowCapacity) {
      const row = lastPage.at(-1)!;
      if (lastPageHeight - row.height < 0) break;
      lastPage.pop();
      movedRows.unshift(row);
      lastPageHeight -= row.height;
    }
    if (movedRows.length > 0) {
      if (lastPage.length === 0) rowPages.pop();
      rowPages.push(movedRows);
      if (movedRows.reduce((sum, item) => sum + item.height, 0) > footerRowCapacity) rowPages.push([]);
    } else if (lastPageHeight > footerRowCapacity) rowPages.push([]);
  }
  const signatureImages = Array.from(new Set([
    signatories?.preparedBy,
    ...(signatories?.reviewedBy ?? []),
    signatories?.approvedBy,
  ].filter((person): person is ProgrammeSignatory => Boolean(person?.signatureDataUrl))
    .map(person => person.signatureDataUrl!)))
    .map(dataUrl => {
      const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
      if (!match) throw new Error("Programme signatures must be converted to JPEG before PDF generation.");
      const bytes = Uint8Array.from(atob(match[1]), character => character.charCodeAt(0));
      return { dataUrl, bytes, stream: ascii85Encode(bytes) };
    });
  const pages: string[] = [];
  const pageCount = rowPages.length;
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    let content = "";
    const headingLeftWidth = 128;
    const headingRightWidth = 84;
    const headingCenterWidth = pageWidth - margin * 2 - headingLeftWidth - headingRightWidth;
    content += rect(margin, tableTop, headingLeftWidth, titleHeight);
    content += rect(margin + headingLeftWidth, tableTop, headingCenterWidth, titleHeight);
    content += rect(margin + headingLeftWidth + headingCenterWidth, tableTop, headingRightWidth, titleHeight);
    const logoHeight = 36;
    const logoWidth = logoHeight * (180 / 59);
    content += `q ${logoWidth.toFixed(2)} 0 0 ${logoHeight.toFixed(2)} ${(margin + (headingLeftWidth - logoWidth) / 2).toFixed(2)} ${(tableTop + (titleHeight - logoHeight) / 2).toFixed(2)} cm /Logo Do Q\n`;
    content += centeredText(auditTitle, margin + headingLeftWidth, tableTop + 20, headingCenterWidth, 10, true);
    if (pageCount > 1) content += centeredText(`Page ${pageIndex + 1} of ${pageCount}`, margin + headingLeftWidth + headingCenterWidth, tableTop + 8, headingRightWidth, 4.5);
    let x = margin;
    fixedHeaders.forEach((header, index) => {
      content += rect(x, headerBottom, fixedWidths[index], headerHeight, [0.91, 0.89, 0.95]);
      const words = header.split(" ");
      const midpoint = Math.ceil(words.length / 2);
      content += centeredText(words.slice(0, midpoint).join(" "), x, headerBottom + 24, fixedWidths[index], 5.2, true);
      if (words.length > 1) content += centeredText(words.slice(midpoint).join(" "), x, headerBottom + 13, fixedWidths[index], 5.2, true);
      x += fixedWidths[index];
    });
    const timelineX = x;
    timeline.months.forEach((month, monthIndex) => {
      const monthX = timelineX + timeline.monthStartSlots[monthIndex] * weekWidth;
      const monthWidth = month.weeks * weekWidth;
      content += rect(monthX, tableTop - 21, monthWidth, 21, [0.91, 0.89, 0.95]);
      content += centeredText(month.label, monthX, tableTop - 14, monthWidth, 4.7, true);
    });
    Array.from({ length: timeline.totalSlots }, (_, week) => {
      const weekX = timelineX + week * weekWidth;
      content += rect(weekX, headerBottom, weekWidth, 21, [0.96, 0.95, 0.98]);
      content += centeredText(`W${timeline.weekNumbers[week]}`, weekX, headerBottom + 7, weekWidth, 3.8, false);
    });
    const remarksX = timelineX + timelineWidth;
    content += rect(remarksX, headerBottom, remarksWidth, headerHeight, [0.91, 0.89, 0.95]);
    content += centeredText("Remarks", remarksX, headerBottom + 18, remarksWidth, 5.4, true);
    let nextRowTop = headerBottom;
    rowPages[pageIndex].forEach(({ item, index: sourceIndex, values, height: rowHeight }) => {
      const y = nextRowTop - rowHeight;
      let cellX = margin;
      values.forEach((value, index) => {
        content += rect(cellX, y, fixedWidths[index], rowHeight, sourceIndex % 2 ? [0.98, 0.98, 0.99] : undefined);
        content += wrappedText(value, cellX, y, fixedWidths[index], rowHeight, 5);
        cellX += fixedWidths[index];
      });
      Array.from({ length: timeline.totalSlots }, (_, week) => {
        content += rect(timelineX + week * weekWidth, y, weekWidth, rowHeight, sourceIndex % 2 ? [0.98, 0.98, 0.99] : undefined);
      });
      const start = Math.max(0, Math.min(timeline.totalSlots, programmeTimelinePosition(item.plannedStartDate, year, false, timeline)));
      const end = Math.max(0, Math.min(timeline.totalSlots, programmeTimelinePosition(item.plannedEndDate, year, true, timeline)));
      const barWidth = Math.max(0, end - start) * weekWidth;
      if (barWidth > 0) {
        content += `0.10 0.32 0.58 rg ${(timelineX + start * weekWidth).toFixed(2)} ${(y + 8).toFixed(2)} ${Math.max(2, barWidth).toFixed(2)} ${(rowHeight - 16).toFixed(2)} re f\n`;
      }
      content += rect(remarksX, y, remarksWidth, rowHeight, sourceIndex % 2 ? [0.98, 0.98, 0.99] : undefined);
      content += wrappedText(item.remarks, remarksX, y, remarksWidth, rowHeight, 5);
      nextRowTop = y;
    });
    if (signatories && pageIndex === pageCount - 1) {
      const footerY = margin;
      const footerWidth = (pageWidth - margin * 2) / 3;
      const signatureGroups = [
        { label: "Prepared By", people: signatories.preparedBy ? [signatories.preparedBy] : [] },
        { label: "Reviewed By", people: signatories.reviewedBy ?? [] },
        { label: "Approved By", people: signatories.approvedBy ? [signatories.approvedBy] : [] },
      ];
      signatureGroups.forEach((group, columnIndex) => {
        const footerX = margin + columnIndex * footerWidth;
        content += rect(footerX, footerY, footerWidth, signatureFooterHeight);
        content += text(group.label, footerX + 5, footerY + signatureFooterHeight - 14, 7, true);
        const people = group.people;
        if (people.length === 0) return;
        const availablePeopleHeight = signatureFooterHeight - 26;
        const personHeight = people.length === 1 ? availablePeopleHeight : availablePeopleHeight / people.length;
        people.forEach((person, personIndex) => {
          const personTop = footerY + signatureFooterHeight - 23 - personIndex * personHeight;
          if (person.signatureDataUrl) {
            const imageIndex = signatureImages.findIndex(image => image.dataUrl === person.signatureDataUrl);
            if (imageIndex < 0) throw new Error("Programme signatures must be converted to JPEG before PDF generation.");
            const imageWidth = Math.min(100, footerWidth - 12);
            const imageHeight = 18;
            const imageX = footerX + (footerWidth - imageWidth) / 2;
            const imageY = personTop - 28;
            content += `q ${imageWidth.toFixed(2)} 0 0 ${imageHeight.toFixed(2)} ${imageX.toFixed(2)} ${imageY.toFixed(2)} cm /Sig${imageIndex} Do Q\n`;
          }
          const metadata = [person.name, person.designation, person.role].filter(Boolean);
          let metadataY = personTop - 40;
          metadata.forEach((value, lineIndex) => {
            const lines = wrapText(value, footerWidth - 14, 6).slice(0, 2);
            for (const line of lines) {
              content += centeredText(line, footerX, metadataY, footerWidth, lineIndex === 0 ? 6.5 : 6, lineIndex === 0);
              metadataY -= 9;
            }
          });
        });
      });
    }
    pages.push(content);
  }
  const encoder = new TextEncoder();
  const logoBytes = Uint8Array.from(atob(programmeLogoJpegBase64), character => character.charCodeAt(0));
  const logoStream = ascii85Encode(logoBytes);
  const pageObjectIds = pages.map((_, index) => 6 + index * 2);
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageObjectIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Type /XObject /Subtype /Image /Width 180 /Height 59 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCII85Decode /DCTDecode] /Length ${encoder.encode(logoStream).length} >>\nstream\n${logoStream}\nendstream`,
  ];
  const signatureObjectIds = signatureImages.map((_, index) => 6 + pages.length * 2 + index);
  pages.forEach((content, index) => {
    const contentId = 7 + index * 2;
    const signatureResources = signatureObjectIds.map((id, signatureIndex) => `/Sig${signatureIndex} ${id} 0 R`).join(" ");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R ${signatureResources} >> >> /Contents ${contentId} 0 R >>`);
    objects.push(`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream`);
  });
  signatureImages.forEach(image => {
    objects.push(`<< /Type /XObject /Subtype /Image /Width 180 /Height 59 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCII85Decode /DCTDecode] /Length ${encoder.encode(image.stream).length} >>\nstream\n${image.stream}\nendstream`);
  });
  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(encoder.encode(pdf).length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, "0")} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return encoder.encode(pdf);
};
const prepareProgrammeSignatories = async (signatories: ProgrammeSignatories): Promise<ProgrammeSignatories> => {
  const convertSignature = async (person: ProgrammeSignatory | null) => {
    if (!person?.signatureDataUrl) return person;
    if (!/^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(person.signatureDataUrl)) {
      throw new Error(`Unable to decode signature for ${person.name || "programme signatory"}.`);
    }
    try {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Image decoding failed"));
        image.src = person.signatureDataUrl!;
      });
      if (!image.naturalWidth || !image.naturalHeight) throw new Error("Image has no dimensions");
      const canvas = document.createElement("canvas");
      canvas.width = 180;
      canvas.height = 59;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
      const imageWidth = image.naturalWidth * scale;
      const imageHeight = image.naturalHeight * scale;
      context.drawImage(image, (canvas.width - imageWidth) / 2, (canvas.height - imageHeight) / 2, imageWidth, imageHeight);
      const jpeg = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("JPEG conversion failed")), "image/jpeg", 0.92);
      });
      const signatureDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("JPEG conversion failed"));
        reader.onerror = () => reject(new Error("JPEG conversion failed"));
        reader.readAsDataURL(jpeg);
      });
      return { ...person, signatureDataUrl };
    } catch {
      throw new Error(`Unable to decode or convert signature for ${person.name || "programme signatory"}.`);
    }
  };
  const [preparedBy, approvedBy, reviewedBy] = await Promise.all([
    convertSignature(signatories.preparedBy),
    convertSignature(signatories.approvedBy),
    Promise.all(signatories.reviewedBy.map(convertSignature)),
  ]);
  return { preparedBy, approvedBy, reviewedBy: reviewedBy as ProgrammeSignatory[] };
};
const programmePdfDownload = async (rows: AuditSchedule[], fileName: string, auditTitle: string, signatories?: ProgrammeSignatories) => {
  const normalizedSignatories = signatories ? await prepareProgrammeSignatories(signatories) : undefined;
  const url = URL.createObjectURL(new Blob([buildProgrammePdf(rows, auditTitle, normalizedSignatories)], { type: "application/pdf" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};
const workflowTone = (value: string) =>
  value === "Approved" || value === "Closed" || value === "Accepted" || value === "Shared"
    ? "default" : value === "Rejected" || value === "Sent Back" ? "destructive" : "secondary";

function FeasibilityBadge({ decision }: { decision?: AuditSchedule["feasibilityDecision"] }) {
  if (decision === "cancelled") {
    return <Badge variant="destructive">Cancelled</Badge>;
  }
  if (decision === "reschedule") {
    return <Badge className="border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-100">Reschedule</Badge>;
  }
  return null;
}

function PageHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>{action}
  </div>;
}

function State({ loading, error, empty, label = "No records found." }: { loading: boolean; error: unknown; empty: boolean; label?: string }) {
  if (loading) return <Card><CardContent className="py-14 text-center text-muted-foreground">Loading…</CardContent></Card>;
  if (error) return <Card className="border-destructive"><CardContent className="py-10 text-center text-destructive">{errorText(error)}</CardContent></Card>;
  if (empty) return <Card><CardContent className="py-14 text-center"><FolderOpen className="mx-auto mb-3 size-8 text-muted-foreground"/><p>{label}</p></CardContent></Card>;
  return null;
}

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  return <div className="flex items-center justify-between pt-4 text-sm text-muted-foreground">
    <span>{total} total</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={page * PAGE_SIZE >= total} onClick={() => onPage(page + 1)}>Next</Button></div>
  </div>;
}

function AuditNav() {
  const capabilities = useAuditCapabilities();
  const links = [["Dashboard", "/audit"], ["For my Action", "/audit/my-actions"], ["Schedules", "/audit/schedules"], ["Plans", "/audit/plans"], ["Audits", "/audit/audits"], ["CAR register", "/audit/cars"], ["Reports", "/audit/reports"]];
  return <nav className="flex gap-1 overflow-x-auto border-b pb-3">{links.filter(([, href]) => capabilities.canOpen(href)).map(([label, href]) => <Button key={href} variant="ghost" size="sm" asChild><Link href={href}>{label}</Link></Button>)}</nav>;
}

function Layout({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-8"><div className="rounded-xl bg-primary p-6 text-primary-foreground"><div className="flex items-center gap-3"><ShieldCheck className="size-8"/><div><p className="font-semibold">QMS Audit Management</p><p className="text-sm opacity-80">ISO 9001 audit lifecycle workspace</p></div></div></div><AuditNav/>{children}</main>;
}

function MyActions() {
  const [page, setPage] = useState(1);
  const query = useListAuditMyActions({ page, limit: PAGE_SIZE }, { query: { queryKey: ["/api/audit/my-actions", { page, limit: PAGE_SIZE }], refetchInterval: 30000 } });
  return <div className="space-y-5">
    <PageHeader title="For my Action" description="Audit work awaiting your review or completion."/>
    <State loading={query.isLoading} error={query.error} empty={!query.data?.items.length} label="No audit items require your action."/>
    {!!query.data?.items.length && <Card className="overflow-x-auto"><Table>
      <TableHeader><TableRow><TableHead>Action item</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead>Due date</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
      <TableBody>{query.data.items.map(item => <TableRow key={`${item.kind}:${item.id}`}>
        <TableCell><Link href={item.href} className="font-semibold text-primary hover:underline">{item.title}</Link></TableCell>
        <TableCell className="capitalize">{({ programme: "Audit schedule", schedule: "Audit", plan: "Audit plan", audit: "Audit execution", car: "Corrective action" } as const)[item.kind]}</TableCell>
        <TableCell><Badge variant={workflowTone(item.status)}>{item.status}</Badge></TableCell>
        <TableCell>{item.dueDate ? date(item.dueDate) : "—"}</TableCell>
        <TableCell className="text-right"><Button size="sm" asChild><Link href={item.href}>{item.action}</Link></Button></TableCell>
      </TableRow>)}</TableBody>
    </Table></Card>}
    {!!query.data?.total && <Pager page={page} total={query.data.total} onPage={setPage}/>}
  </div>;
}

function Dashboard() {
  const query = useGetAuditDashboard();
  const metrics = (query.data?.metrics ?? {}) as Record<string, unknown>;
  const auditsMetric = (metrics.audits ?? {}) as Record<string, unknown>;
  const number = (keys: string[], fallback?: unknown) => Number([...keys.map(k => metrics[k]), fallback].find(v => v !== undefined && v !== null) ?? 0);
  const open = number(["openAudits", "open"], auditsMetric.open);
  const closed = number(["closedAudits", "closed"], auditsMetric.closed);
  const findings = ["Conformity", "Observation", "Minor NC", "Major NC"].map(k => ({ name: k, value: Number((metrics.findingsByClassification as Record<string, number> | undefined)?.[k] ?? metrics[k] ?? 0) }));
  const carMap = (metrics.carsByStatus ?? metrics.carStatus ?? {}) as Record<string, number>;
  const carStatusValue = (label: string) => {
    const exact = carMap[label] ?? carMap[label.toLowerCase()];
    if (exact !== undefined) return Number(exact);
    const match = Object.entries(carMap).find(([key]) => key.toLowerCase() === label.toLowerCase());
    return Number(match?.[1] ?? 0);
  };
  const cars = ["Open", "Submitted", "Accepted", "Rejected", "Closed"].map(k => ({ name: k, value: carStatusValue(k) }));
  const totalCars = cars.reduce((sum, item) => sum + item.value, 0);
  const overdue = Array.isArray(metrics.overdueCarItems)
    ? (metrics.overdueCarItems as Array<Record<string, unknown>>)
    : Array.isArray(metrics.overdueCars)
      ? (metrics.overdueCars as Array<Record<string, unknown>>)
      : [];
  const overdueCount = overdue.length || number(["overdueCarsCount", "overdueCars"]);
  const escalations = useGetAuditEscalations({ page: 1, limit: 20 });
  const openEscalations = (escalations.data?.items ?? []).filter((e) => e.status === "open");
  if (query.isLoading || query.error) return <State loading={query.isLoading} error={query.error} empty={false}/>;
  return <div className="space-y-6">
    <PageHeader title="Audit dashboard" description={`Live operational view · refreshed ${date(query.data?.generatedAt)}`}/>
    <div className="grid gap-4 md:grid-cols-4">
      <Metric label="Open audits" value={open} icon={<ClipboardCheck/>}/><Metric label="Closed audits" value={closed} icon={<CheckCircle2/>}/>
      <Metric label="Open CARs" value={cars.find(c => c.name === "Open")?.value ?? 0} icon={<AlertTriangle/>}/><Metric label="Overdue CARs" value={overdueCount} icon={<CalendarDays/>}/>
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      <Card><CardHeader><CardTitle>Findings by classification</CardTitle><CardDescription>Current classification mix</CardDescription></CardHeader><CardContent className="space-y-4">{findings.map((item, index) => <div key={item.name}><div className="mb-1 flex justify-between text-sm"><span>{item.name}</span><b>{item.value}</b></div><Progress value={findings.reduce((a,b)=>a+b.value,0) ? item.value / findings.reduce((a,b)=>a+b.value,0) * 100 : 0} className={index === 3 ? "[&>div]:bg-destructive" : ""}/></div>)}</CardContent></Card>
      <Card><CardHeader><CardTitle>CAR status pipeline</CardTitle><CardDescription>Progress from open to verified closure</CardDescription></CardHeader><CardContent className="space-y-4">{cars.map(item => <div key={item.name}><div className="mb-1 flex justify-between text-sm"><span>{item.name}</span><b>{item.value}</b></div><Progress value={totalCars ? item.value / totalCars * 100 : 0}/></div>)}</CardContent></Card>
    </div>
    <Card className={overdue.length ? "border-destructive" : ""}><CardHeader><CardTitle className="flex items-center gap-2"><AlertTriangle className="size-5"/>Overdue CAR alerts</CardTitle></CardHeader><CardContent>{overdue.length ? <div className="space-y-2">{overdue.map((item, i) => <div key={String(item.id ?? i)} className="flex justify-between rounded-md bg-muted p-3 text-sm"><span>{String(item.responsibleDepartment ?? item.title ?? `CAR ${i + 1}`)}</span><Badge variant="destructive">{date(item.dueDate as string)}</Badge></div>)}</div> : <p className="text-sm text-muted-foreground">No overdue CARs.</p>}</CardContent></Card>
    <Card><CardHeader><CardTitle>Open escalations</CardTitle><CardDescription>Records that breached an escalation rule</CardDescription></CardHeader><CardContent>{openEscalations.length ? <div className="space-y-2">{openEscalations.map((e) => <div key={e.id} className="flex justify-between rounded-md bg-muted p-3 text-sm"><span className="capitalize">{e.recordType.replaceAll("_", " ")}</span><Badge variant="destructive">{e.level} · due {date(e.dueAt)}</Badge></div>)}</div> : <p className="text-sm text-muted-foreground">No open escalations.</p>}</CardContent></Card>
  </div>;
}

function Metric({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return <Card><CardContent className="flex items-center justify-between p-5"><div><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-3xl font-semibold">{value}</p></div><div className="rounded-lg bg-accent p-3 text-accent-foreground">{icon}</div></CardContent></Card>;
}

export function ScheduleForm({ initial, onClose, parentId, parentRange }: { initial?: AuditSchedule; onClose: () => void; parentId?: string; parentRange?: ProgrammeRange }) {
  const permissions = useAuditCapabilities();
  const qc = useQueryClient(); const { toast } = useToast();
  const fc = useFieldControls("audit", "schedule"); const ro = (key: string) => !permissions.can("schedules", "create_edit") || fc.fieldProps(key).disabled; const req = (key: string) => fc.fieldProps(key).required;
  const [createdScheduleId, setCreatedScheduleId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<AuditSchedule>(initial ?? {
    id: crypto.randomUUID(), parentId: parentId ?? null, year: new Date().getFullYear(), title: "", projectIds: [], auditTypes: [],
    auditCategory: "", departmentProject: "", location: "", processProductOwner: "",
    plannedStartDate: "", plannedEndDate: "", qaqcReference: "",
    auditNumber: "", qaqcScope: "System and Process audits against ISO 9001:2015",
    qaqcClauses: "ISO 9001 — All clauses", remarks: "", l1Name: "", l1ReviewStatus: "Pending",
    l1ReviewComments: "", l1Attachments: [], l2Name: "", l2ReviewStatus: "Pending", l2ReviewComments: "",
    l2Attachments: [], memoDescription: "", memoCirculation: "", ownerId: "", workflowState: "Draft",
    currentApprovalRole: null, approvalRoles: [], canReview: false,
  });
  const create = useCreateAuditSchedule(); const update = useUpdateAuditSchedule();
  const auditTypes = useLov("audit_types");
  const auditCategories = useLov("audit_categories");
  const departments = useLov("departments");
  const projects = useListPlatformProjects({ page: 1, limit: 200 });
  const projectRows = projects.data?.items ?? [];
  const projectOptions = projectRows.map(project => ({
    value: project.id,
    label: project.code ? `${project.code} — ${project.name}` : project.name,
  }));
  const selectedAuditType = form.auditTypes?.[0] ?? "";
  const filteredCategories = categoryOptionsForAuditType(auditCategories.options, selectedAuditType);
  const legacyCategoryUnchanged = Boolean(initial && initial.auditCategory === form.auditCategory &&
    initial.auditTypes?.length === form.auditTypes?.length &&
    initial.auditTypes?.every(type => form.auditTypes?.includes(type)));
  const categoryOptions = legacyCategoryUnchanged
    ? withLegacyOption(filteredCategories, form.auditCategory)
    : filteredCategories;
  const selectedAuditTypeLabel = auditTypes.options.find(option => option.value === selectedAuditType)?.label;
  const isProcessAudit = selectedAuditType === PROCESS_AUDIT_TYPE || selectedAuditTypeLabel === PROCESS_AUDIT_TYPE;
  const selectedProjectId = form.projectIds?.[0]
    ?? projectRows.find(project => project.name === form.departmentProject)?.id
    ?? "";
  const ownerScopeKey = isProcessAudit
    ? (form.departmentProject?.trim() ? `department:${form.departmentProject.trim()}` : "")
    : (selectedProjectId ? `project:${selectedProjectId}` : "");
  const processOwners = useQuery<Array<{ id: string; fullName: string; email?: string | null; designation?: string | null }>>({
    queryKey: ["/api/audit/process-product-owners", ownerScopeKey],
    queryFn: () => {
      const params = new URLSearchParams();
      if (isProcessAudit && form.departmentProject?.trim()) params.set("department", form.departmentProject.trim());
      else if (!isProcessAudit && selectedProjectId) params.set("projectId", selectedProjectId);
      return customFetch(`/api/audit/process-product-owners?${params.toString()}`, { method: "GET" });
    },
    enabled: Boolean(ownerScopeKey),
  });
  const processOwnerOptions = [...new Map((processOwners.data ?? []).map(user => [user.fullName, user])).values()]
    .map(user => ({ value: user.fullName, label: auditUserLabel(user.fullName, user.email) }));
  useEffect(() => {
    if (!ownerScopeKey || !processOwners.data || !form.processProductOwner) return;
    if (initial?.processProductOwner && form.processProductOwner === initial.processProductOwner) return;
    if (!processOwners.data.some(user => user.fullName === form.processProductOwner)) {
      setForm(current => ({ ...current, processProductOwner: "" }));
    }
  }, [ownerScopeKey, processOwners.data, form.processProductOwner, initial?.processProductOwner]);
  useEffect(() => {
    if (isProcessAudit || !projectRows.length) return;
    const selected = form.projectIds?.[0]
      ? projectRows.find(project => project.id === form.projectIds![0])
      : projectRows.find(project => project.name === form.departmentProject);
    if (!selected || (form.projectIds?.[0] === selected.id && form.departmentProject === selected.name)) return;
    setForm(current => ({ ...current, projectIds: [selected.id], departmentProject: selected.name }));
  }, [isProcessAudit, projectRows, form.projectIds, form.departmentProject]);
  const selectProject = (projectId: string) => {
    const project = projectRows.find(item => item.id === projectId);
    setForm(current => ({
      ...current,
      projectIds: [projectId],
      departmentProject: project?.name ?? "",
    }));
    setErrors(current => {
      if (!current.departmentProject && !current.projectIds) return current;
      const next = { ...current };
      delete next.departmentProject;
      delete next.projectIds;
      return next;
    });
  };
  const selectAuditType = (value: string) => {
    setForm(current => ({
      ...current, auditTypes: [value], projectIds: [], departmentProject: "",
      auditCategory: (() => {
        const choices = categoryOptionsForAuditType(auditCategories.options, value);
        return choices.length === 1 ? choices[0].value
          : choices.some(option => option.value === current.auditCategory) ? current.auditCategory : "";
      })(),
    }));
    setErrors(current => {
      const next = { ...current };
      delete next.auditTypes;
      delete next.auditCategory;
      delete next.departmentProject;
      delete next.projectIds;
      return next;
    });
  };
  const selectedDepartmentValue = departments.options.find(option =>
    option.value === form.departmentProject || option.label === form.departmentProject)?.value ?? form.departmentProject ?? "";
  const selectDepartment = (value: string) => {
    const department = departments.options.find(option => option.value === value);
    setForm(current => ({ ...current, projectIds: [], departmentProject: department?.label ?? value }));
    setErrors(current => {
      const next = { ...current };
      delete next.departmentProject;
      delete next.projectIds;
      return next;
    });
  };
  const save = async () => {
    const missing: Record<string, string> = {};
    if (!form.auditTypes?.length) missing.auditTypes = "Audit Type is required.";
    if (!form.auditCategory) missing.auditCategory = "Audit Category is required.";
    else if (!categoryOptions.some(option => option.value === form.auditCategory)) {
      missing.auditCategory = "Choose an Audit Category linked to the selected Audit Type.";
    }
    if (!form.departmentProject?.trim() || (!isProcessAudit && !form.projectIds?.length)) missing.departmentProject = `${isProcessAudit ? "Department" : "Project"} is required.`;
    if (!form.title.trim()) missing.title = "Audit Title is required.";
    if (!form.processProductOwner?.trim()) missing.processProductOwner = "Process / Product Owner is required.";
    if (!form.plannedStartDate) missing.plannedStartDate = "From Date is required.";
    if (!form.plannedEndDate) missing.plannedEndDate = "To Date is required.";
    Object.assign(missing, scheduleDateErrors(form, parentRange));
    const alwaysOptional = new Set(["activityRoleAssignments", "location", "l1Name", "l1ReviewStatus", "l1ReviewComments", "l1Attachments", "l2Name", "l2ReviewStatus", "l2ReviewComments", "l2Attachments", "memoDescription", "memoCirculation"]);
    for (const key of fc.mandatoryFieldKeys()) {
      if (alwaysOptional.has(key)) continue;
      if (missing[key]) continue;
      const value = (form as unknown as Record<string, unknown>)[key];
      const empty = Array.isArray(value) ? value.length === 0 : value == null || (typeof value === "string" && !value.trim());
      if (empty) missing[key] = "This field is required by your administrator.";
    }
    if (Object.keys(missing).length) {
      setErrors(missing);
      const first = Object.keys(missing)[0];
      requestAnimationFrame(() => document.getElementById(`schedule-${first}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
      toast({ title: "Complete required fields", description: "Update the fields highlighted in red.", variant: "destructive" });
      return;
    }
    setErrors({});
    let savedScheduleId: string | null = null;
    // This form no longer edits assignments. Omission preserves historical
    // defaults server-side without revalidating or overwriting hidden data.
    const { activityRoleAssignments: _assignments, ...data } = form;
    try {
      if (initial) {
        await update.mutateAsync({ id: initial.id, data });
        savedScheduleId = initial.id;
      } else if (createdScheduleId) {
        await update.mutateAsync({ id: createdScheduleId, data: { ...data, id: createdScheduleId } });
        savedScheduleId = createdScheduleId;
      }
      else {
        await create.mutateAsync({ data });
        savedScheduleId = form.id;
        setCreatedScheduleId(savedScheduleId);
      }
      void refreshAuditScheduleQueries(qc, form.parentId);
      toast({ title: initial ? "Schedule updated" : "Schedule created" });
      onClose();
    } catch (e) {
      toast({
        title: "Unable to save",
        description: errorText(e),
        variant: "destructive",
      });
    }
  };
  const field = (key: keyof AuditSchedule, value: unknown) => {
    const nextForm = { ...form, [key]: value } as AuditSchedule;
    setForm(nextForm);
    setErrors(current => {
      if (key === "plannedStartDate" || key === "plannedEndDate") {
        const next = { ...current };
        delete next.plannedStartDate;
        delete next.plannedEndDate;
        return { ...next, ...scheduleDateErrors(nextForm, parentRange) };
      }
      const related = key === "l1ReviewStatus" ? "l1ReviewComments" : key === "l2ReviewStatus" ? "l2ReviewComments" : undefined;
      if (!current[key] && (!related || !current[related])) return current;
      const next = { ...current }; delete next[key]; if (related) delete next[related];
      return next;
    });
  };
  const error = (key: keyof AuditSchedule) => errors[key] ? <p className="mt-1 text-sm font-medium text-destructive" role="alert">{errors[key]}</p> : null;
  const invalid = (key: keyof AuditSchedule) => errors[key] ? "border-destructive focus-visible:ring-destructive" : "";
  return <div className="grid gap-4 py-2">
    <div id="schedule-auditTypes"><Label>1. Audit Type *</Label><Select value={form.auditTypes?.[0] ?? ""} disabled={auditTypes.isLoading || ro("auditTypes")} onValueChange={selectAuditType}><SelectTrigger aria-invalid={!!errors.auditTypes} className={invalid("auditTypes")}><SelectValue placeholder="Select audit type"/></SelectTrigger><SelectContent>{withLegacyOption(auditTypes.options, form.auditTypes?.[0]).map(x=><SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent></Select>{error("auditTypes")}</div>
    <div id="schedule-auditCategory"><Label>2. Audit Category *</Label><Select value={form.auditCategory ?? ""} disabled={!selectedAuditType || auditCategories.isLoading || ro("auditCategory")} onValueChange={v => field("auditCategory", v)}><SelectTrigger aria-invalid={!!errors.auditCategory} className={invalid("auditCategory")}><SelectValue placeholder={selectedAuditType ? "Select category" : "Select Audit Type first"}/></SelectTrigger><SelectContent>{categoryOptions.map(x => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent></Select>{selectedAuditType && !auditCategories.isLoading && !filteredCategories.length && <p className="mt-1 text-xs text-muted-foreground">No Audit Categories are linked to this Audit Type in master data.</p>}{error("auditCategory")}</div>
    <div id="schedule-departmentProject">
      <Label>3. {isProcessAudit ? "Department" : "Project"} *</Label>
      <Select value={isProcessAudit ? selectedDepartmentValue : selectedProjectId}
        disabled={isProcessAudit ? departments.isLoading || ro("departmentProject") : projects.isLoading || projects.isError || projectOptions.length === 0 || ro("departmentProject")}
        onValueChange={isProcessAudit ? selectDepartment : selectProject}>
        <SelectTrigger aria-invalid={!!errors.departmentProject} className={invalid("departmentProject")}>
          <SelectValue placeholder={isProcessAudit ? (departments.isLoading ? "Loading departments…" : "Select department") : (projects.isLoading ? "Loading projects…" : "Select project")} />
        </SelectTrigger>
        <SelectContent>
          {(isProcessAudit ? withLegacyOption(departments.options, form.departmentProject) : projectOptions).map(x => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}
        </SelectContent>
      </Select>
      {isProcessAudit && departments.error
        ? <p className="mt-1 text-sm text-destructive" role="alert">Departments could not be loaded. Ask an administrator to configure the departments master-data list.</p>
        : isProcessAudit && !departments.isLoading && departments.options.length === 0
          ? <p className="mt-1 text-sm text-muted-foreground">No active departments are available in master data.</p>
          : !isProcessAudit && projects.isError
        ? <p className="mt-1 text-sm text-destructive" role="alert">Projects could not be loaded. Please try again or contact an administrator.</p>
        : !projects.isLoading && projectOptions.length === 0
          ? <p className="mt-1 text-sm text-muted-foreground">No active projects are available. Ask an administrator to add a project in organization settings.</p>
          : null}
      {error("departmentProject")}
    </div>
    <div id="schedule-location"><Label>4. Location</Label><Input value={form.location ?? ""} disabled={ro("location")} onChange={e => field("location", e.target.value)} placeholder="Optional"/></div>
    <div id="schedule-title"><Label>5. Audit Title *</Label><Input aria-invalid={!!errors.title} className={invalid("title")} value={form.title} disabled={ro("title")} onChange={e => field("title", e.target.value)}/>{error("title")}</div>
    <div id="schedule-processProductOwner"><Label>6. Process / Product Owner *</Label><Select value={form.processProductOwner ?? ""} disabled={!ownerScopeKey || processOwners.isLoading || !!processOwners.error || ro("processProductOwner")} onValueChange={v => field("processProductOwner", v)}><SelectTrigger aria-invalid={!!errors.processProductOwner} className={invalid("processProductOwner")}><SelectValue placeholder={!ownerScopeKey ? (isProcessAudit ? "Select a department first" : "Select a project first") : "Select owner"}/></SelectTrigger><SelectContent>{withLegacyOption(processOwnerOptions, initial?.processProductOwner === form.processProductOwner ? form.processProductOwner : "").map(x => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent></Select>{error("processProductOwner")}{processOwners.error && <p className="mt-1 text-xs text-destructive">Unable to load eligible owners. <button type="button" className="underline" onClick={() => processOwners.refetch()}>Retry</button></p>}{ownerScopeKey && !processOwners.isLoading && !processOwners.error && !processOwnerOptions.length && <p className="mt-1 text-xs text-muted-foreground">No active Audit user with Product / Process Owner authorization is linked to this {isProcessAudit ? "department" : "project"} or organization-wide.</p>}</div>
     <div className="grid grid-cols-2 gap-3"><div id="schedule-plannedStartDate"><Label>7. From Date *</Label><Input aria-invalid={!!errors.plannedStartDate} className={invalid("plannedStartDate")} type="date" min={parentRange?.fromDate} max={parentRange?.toDate} value={form.plannedStartDate.slice(0,10)} disabled={ro("plannedStartDate")} onChange={e => field("plannedStartDate", e.target.value)}/>{error("plannedStartDate")}</div><div id="schedule-plannedEndDate"><Label>To Date *</Label><Input aria-invalid={!!errors.plannedEndDate} className={invalid("plannedEndDate")} type="date" min={parentRange?.fromDate} max={parentRange?.toDate} value={form.plannedEndDate.slice(0,10)} disabled={ro("plannedEndDate")} onChange={e => field("plannedEndDate", e.target.value)}/>{error("plannedEndDate")}</div></div>
    {parentRange && <p data-testid="text-audit-valid-date-range" className="-mt-2 text-xs text-muted-foreground">Valid date range to create this Audit: {formatDate(parentRange.fromDate)} to {formatDate(parentRange.toDate)} (inclusive).</p>}
    <div><Label>8. QA/QC Reference *</Label><Input readOnly value={form.qaqcReference ?? ""} placeholder="Assigned when Audit Schedule is submitted"/></div>
    <div><Label>9. Audit Number / Site Visit No. *</Label><Input readOnly value={form.auditNumber ?? ""} placeholder="Assigned when this audit is saved"/></div>
    <div><Label>10. QA/QC Scope *</Label><Input readOnly value={form.qaqcScope ?? ""}/></div>
    <div><Label>11. QA/QC Clauses *</Label><Input readOnly value={form.qaqcClauses ?? ""}/></div>
    <div><Label>12. Remarks{req("remarks") ? " *" : ""}</Label><Textarea value={form.remarks ?? ""} disabled={ro("remarks")} onChange={e => field("remarks", e.target.value)}/></div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => void save()} disabled={create.isPending || update.isPending}>Save audit</Button></DialogFooter>
  </div>;
}

function PostApprovalAdditionBadge({ schedule }: { schedule: AuditSchedule }) {
  if (!schedule.postApprovalAddition) return null;
  return <Badge variant="outline" className="w-fit max-w-full gap-1 whitespace-normal border-amber-400/70 bg-amber-400/10 text-foreground">
    <CalendarPlus className="size-3.5 shrink-0" aria-hidden="true"/>Added after schedule approval
  </Badge>;
}

function ScheduleGantt({ items, onDisplay, onEdit, onNewPlan, planCreationDisabled }: {
  items: AuditSchedule[];
  onDisplay: (item: AuditSchedule) => void;
  onEdit: (item: AuditSchedule) => void;
  onNewPlan: (item: AuditSchedule) => void;
  planCreationDisabled: boolean;
}) {
  if (items.length === 0) return null;

  const year = items[0]?.year ?? new Date().getFullYear();
  const timeline = programmeTimeline(year);
  const { months, totalSlots, weekNumbers } = timeline;
  const weekWidth = 36;
  const timelineWidth = totalSlots * weekWidth;
  const fixedColumns = [
    { label: "Business Category", width: 190 },
    { label: "Department / Project", width: 190 },
    { label: "Process Owner", width: 170 },
    { label: "Audit Number / Site Visit No", width: 180 },
    { label: "QA/QC Reference", width: 160 },
    { label: "QA/QC Scope", width: 220 },
    { label: "QA/QC Clauses", width: 190 },
  ];
  const remarksWidth = 220;
  const totalWidth = fixedColumns.reduce((sum, column) => sum + column.width, 0) + timelineWidth + remarksWidth;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
      <div style={{ minWidth: totalWidth }}>
        <div className="flex border-b bg-muted/40 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          {fixedColumns.map(column => (
            <div key={column.label} className="flex h-16 shrink-0 items-center border-r px-3" style={{ width: column.width }}>{column.label}</div>
          ))}
          <div className="shrink-0" style={{ width: timelineWidth }}>
            <div className="flex h-8 border-b">
              {months.map(month => (
                <div key={month.label} className="flex shrink-0 items-center justify-center border-r px-1 text-center" style={{ width: month.weeks * weekWidth }}>{month.label}</div>
              ))}
            </div>
            <div className="flex h-8">
              {weekNumbers.map(week => (
                <div key={week} className="flex shrink-0 items-center justify-center border-r" style={{ width: weekWidth }}>W{week}</div>
              ))}
            </div>
          </div>
          <div className="flex h-16 shrink-0 items-center border-l px-3" style={{ width: remarksWidth }}>Remarks</div>
        </div>
        <div className="divide-y text-sm">
          {items.map(item => {
            const startPosition = programmeTimelinePosition(item.plannedStartDate, year, false, timeline);
            const endPosition = programmeTimelinePosition(item.plannedEndDate, year, true, timeline);
            const barLeft = Math.max(0, Math.min(totalSlots, startPosition)) * weekWidth;
            const barWidth = Math.max(0, Math.min(totalSlots, endPosition) * weekWidth - barLeft);

            return (
              <div key={item.id} className="group flex min-h-24 transition-colors hover:bg-muted/30">
                <div className="flex shrink-0 flex-col justify-center border-r p-3" style={{ width: fixedColumns[0].width }}>
                  <span className="font-medium">{item.auditCategory || "—"}</span>
                  {item.postApprovalAddition && <div className="mt-1"><PostApprovalAdditionBadge schedule={item}/></div>}
                  {item.feasibilityDecision && <div className="mt-1"><FeasibilityBadge decision={item.feasibilityDecision}/></div>}
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onDisplay(item)}>Display</Button>
                    {item.workflowState === "Draft" && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onEdit(item)}>Edit</Button>}
                    {item.feasibilityFeedback && <Button size="icon" variant="ghost" className="size-7" aria-label="View feasibility feedback" title="View Remarks / Feedback" onClick={() => onDisplay(item)}><Info className="size-4"/></Button>}
                    {item.workflowState === "Approved" && <Button size="sm" className="h-7 px-2 text-xs" title={!item.parentId ? "New Plans require an audit belonging to a New Schedule" : planCreationDisabled ? "New plans cannot be created while the audit schedule is submitted" : item.hasPlan ? "An Audit Plan already exists for this Audit Schedule" : item.feasibilityDecision === "cancelled" ? "This audit was cancelled and cannot be planned" : "Create Audit Plan"} disabled={!item.parentId || planCreationDisabled || item.hasPlan || item.feasibilityDecision === "cancelled"} onClick={() => onNewPlan(item)}>New Plan</Button>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center border-r p-3 text-xs" style={{ width: fixedColumns[1].width }}>{item.departmentProject || "—"}</div>
                <div className="flex shrink-0 items-center border-r p-3 text-xs" style={{ width: fixedColumns[2].width }}>{item.processProductOwner || "—"}</div>
                <div className="flex shrink-0 items-center border-r p-3 text-xs" style={{ width: fixedColumns[3].width }}>{item.auditNumber || "—"}</div>
                <div className="flex shrink-0 items-center border-r p-3 text-xs" style={{ width: fixedColumns[4].width }}>{item.qaqcReference || "—"}</div>
                <div className="flex shrink-0 items-center border-r p-3 text-xs leading-relaxed" style={{ width: fixedColumns[5].width }}>{item.qaqcScope || "—"}</div>
                <div className="flex shrink-0 items-center border-r p-3 text-xs leading-relaxed" style={{ width: fixedColumns[6].width }}>{item.qaqcClauses || "—"}</div>
                <div className="relative shrink-0" style={{ width: timelineWidth }}>
                  <div className="absolute inset-0 flex pointer-events-none">
                    {Array.from({ length: totalSlots }, (_, week) => <div key={week} className="h-full shrink-0 border-r border-border/60" style={{ width: weekWidth }} />)}
                  </div>
                  {barWidth > 0 && (
                    <button
                      type="button"
                      className="absolute top-1/2 -translate-y-1/2 h-8 rounded-md bg-primary text-primary-foreground shadow-md flex items-center overflow-hidden text-[10px] px-2 whitespace-nowrap cursor-pointer transition-transform hover:scale-[1.02] border border-primary-foreground/20 hover:brightness-110 group-hover:shadow-lg" 
                      style={{ left: barLeft, width: Math.max(barWidth, 4) }}
                      onClick={() => onDisplay(item)}
                      title={`${date(item.plannedStartDate)} – ${date(item.plannedEndDate)}`}
                    >
                      {barWidth > 80 && <span className="truncate font-medium">{date(item.plannedStartDate)} – {date(item.plannedEndDate)}</span>}
                    </button>
                  )}
                </div>
                <div className="flex shrink-0 items-center border-l p-3 text-xs leading-relaxed" style={{ width: remarksWidth }}>{item.remarks || "—"}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ProgrammeForm({ onClose }: { onClose: () => void }) {
  const create = useCreateAuditProgramme();
  const leads = useListAuditTeamLeads();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [teamLeadIds, setTeamLeadIds] = useState<string[]>([]);
  const [leadError, setLeadError] = useState("");
  const save = () => {
    if (!title.trim() || !fromDate || !toDate) {
      toast({ title: "Complete the programme details", description: "Audit Title, From Date and To Date are required.", variant: "destructive" });
      return;
    }
    if (toDate < fromDate) {
      toast({ title: "Invalid date range", description: "To Date must be on or after From Date.", variant: "destructive" });
      return;
    }
    if (!teamLeadIds.length) {
      setLeadError("Select at least one Audit Team Lead.");
      return;
    }
    if (leads.isError || leads.isLoading || teamLeadIds.some(id => !leads.data?.some(user => user.id === id))) {
      setLeadError("Reload the eligible Audit Team Leads before saving.");
      return;
    }
    create.mutate({ data: { title: title.trim(), fromDate, toDate, teamLeadIds } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/audit/programmes"] });
        toast({ title: "Audit schedule created" });
        onClose();
      },
      onError: (error) => toast({ title: "Unable to create audit schedule", description: errorText(error), variant: "destructive" }),
    });
  };
  return <div className="grid gap-4 py-2">
    <div><Label htmlFor="programme-title">Audit Title</Label><Input id="programme-title" value={title} onChange={e => setTitle(e.target.value)} /></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><Label htmlFor="programme-from">From Date</Label><Input id="programme-from" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} /></div>
      <div><Label htmlFor="programme-to">To Date</Label><Input id="programme-to" type="date" value={toDate} onChange={e => setToDate(e.target.value)} /></div>
    </div>
    <div>
      <Label>Audit Team Lead *</Label>
      <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="outline" aria-invalid={!!leadError} className="mt-2 w-full justify-between font-normal" disabled={leads.isLoading || leads.isError}>
        <span className="truncate">{teamLeadIds.length ? teamLeadIds.map(id => {
          const user = leads.data?.find(user => user.id === id);
          return user ? auditTeamLeadLabel(user) : null;
        }).filter(Boolean).join(", ") : leads.isLoading ? "Loading team leads…" : "Select Audit Team Lead(s)"}</span><ChevronDown className="ml-2 size-4 shrink-0"/>
      </Button></DropdownMenuTrigger><DropdownMenuContent className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-64 overflow-y-auto">
        {(leads.data ?? []).map(user => <DropdownMenuCheckboxItem key={user.id} checked={teamLeadIds.includes(user.id)} onSelect={event => event.preventDefault()} onCheckedChange={checked => {
          setTeamLeadIds(current => checked === true ? [...new Set([...current, user.id])] : current.filter(id => id !== user.id));
          setLeadError("");
        }}>{auditTeamLeadLabel(user)}</DropdownMenuCheckboxItem>)}
      </DropdownMenuContent></DropdownMenu>
      {leadError && <p className="mt-1 text-sm text-destructive" role="alert">{leadError}</p>}
      {leads.isError && <p className="mt-1 text-sm text-destructive">Unable to load Audit Team Leads. Close and reopen this form to retry.</p>}
      {!leads.isLoading && !leads.isError && !leads.data?.length && <p className="mt-1 text-sm text-muted-foreground">No eligible users. Assign an active Audit Team Lead role to an active user with Audit application access first.</p>}
    </div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={create.isPending || leads.isLoading || leads.isError || !leads.data?.length}>Save audit schedule</Button></DialogFooter>
  </div>;
}

function ProgrammeSubmitDialog({ item, onClose, onSubmitted }: {
  item: ProgrammeSubmission;
  onClose: () => void;
  onSubmitted: (updated: AuditProgramme) => void;
}) {
  const [initialContent] = useState(() => submissionMemoContent(item));
  const [reference, setReference] = useState(initialContent.reference);
  const [from, setFrom] = useState(item.submissionFrom ?? "");
  const [to, setTo] = useState(item.submissionTo ?? "");
  const [defaultsKey] = useState(() => crypto.randomUUID());
  const memoDefaults = useGetPlatformAuditMemoDefaults({ query: {
    queryKey: [...getGetPlatformAuditMemoDefaultsQueryKey(), "submission", defaultsKey],
    staleTime: 0, refetchOnWindowFocus: false, retry: 1,
  } });
  const [defaultsLoaded, setDefaultsLoaded] = useState(false);
  useEffect(() => {
    if (!memoDefaults.data || defaultsLoaded) return;
    const headings = submissionMemoDefaults(memoDefaults.data, item);
    setFrom(headings.from);
    setTo(headings.to);
    const defaultMemo = submissionDefaultMemo(memoDefaults.data);
    if (defaultMemo) setMailBody(defaultMemo);
    setDefaultsLoaded(true);
  }, [memoDefaults.data, defaultsLoaded, item]);
  const [subject, setSubject] = useState(initialContent.subject);
  const [mailBody, setMailBody] = useState(initialContent.mailBody);
  const defaultMemo = memoDefaults.data ? submissionDefaultMemo(memoDefaults.data) : "";
  const submitMutation = useSubmitAuditProgramme();
  const submit = confirmedWorkflowMutation(submitMutation, () => ({
    action: item.workflowState === "Sent Back" ? "resubmit" : "submit",
    document: `"${item.title}"`,
  }));
  const confirmation = workflowConfirmationMessage(item.workflowState === "Sent Back" ? "resubmit" : "submit", `"${item.title}"`);
  const { toast } = useToast();
  const submitProgramme = () => {
    if (!defaultsLoaded || !subject.trim() || !mailBody.trim()) return;
    submit.mutate({ id: item.id, data: {
      reference: reference.trim(), from: from.trim(), to: to.trim(),
      subject: subject.trim(), mailBody: mailBody.trim(),
    } }, {
      onSuccess: updated => { onSubmitted(updated); onClose(); },
      onError: e => toast({ title: "Unable to submit schedule", description: errorText(e), variant: "destructive" }),
    });
  };
  return <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
    <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col">
      <DialogHeader>
        <DialogTitle>{confirmation.title}</DialogTitle>
        <DialogDescription>{confirmation.description} Enter the reference, email subject, and memo for this approval submission. From and To are read-only memo headings managed in Quality Audit Settings → Audit memo, not email sender or recipient addresses. Submit and Resubmit email the first approval level through the configured SMTP connector unless an email rule disables it.</DialogDescription>
      </DialogHeader>
      <div className="grid min-h-0 gap-4 overflow-y-auto py-2 pr-1">
        {!defaultsLoaded && (memoDefaults.isError
          ? <p role="alert" className="text-sm text-destructive">Memo defaults could not be loaded. <Button variant="link" onClick={() => void memoDefaults.refetch()}>Retry</Button></p>
          : <p role="status" className="text-sm text-muted-foreground">Loading memo defaults…</p>)}
        <div className="grid gap-2"><Label htmlFor="schedule-submission-reference">Reference</Label><Input id="schedule-submission-reference" value={reference} onChange={event => setReference(event.target.value)} maxLength={500}/></div>
        <div className="grid gap-2"><Label htmlFor="schedule-submission-from">From</Label><Input id="schedule-submission-from" value={from} readOnly placeholder="Memo From heading" maxLength={500} disabled={!defaultsLoaded} className="bg-muted/40"/></div>
        <div className="grid gap-2"><Label htmlFor="schedule-submission-to">To</Label><Input id="schedule-submission-to" value={to} readOnly placeholder="Memo To heading" maxLength={500} disabled={!defaultsLoaded} className="bg-muted/40"/></div>
        <div className="grid gap-2"><Label htmlFor="schedule-submission-subject">Subject</Label><Input id="schedule-submission-subject" value={subject} onChange={event => setSubject(event.target.value)} maxLength={200}/></div>
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="schedule-submission-body">Memo</Label>
            <Button type="button" variant="outline" size="sm" onClick={() => setMailBody(defaultMemo)} disabled={!defaultsLoaded || !defaultMemo || mailBody === defaultMemo}>Use default memo</Button>
          </div>
          <Textarea id="schedule-submission-body" value={mailBody} onChange={event => setMailBody(event.target.value)} rows={6} maxLength={10000} disabled={!defaultsLoaded}/>
          {defaultsLoaded && !defaultMemo && <p className="text-xs text-muted-foreground">No default memo is set. An administrator can add one in Quality Audit Settings → Audit memo.</p>}
        </div>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={submitProgramme} disabled={!defaultsLoaded || submit.isPending || !subject.trim() || !mailBody.trim()}>{confirmation.confirmLabel}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ProgrammeSendBackDialog({ item, onClose, onSentBack }: {
  item: Pick<AuditProgramme, "id" | "title" | "submissionToken">;
  onClose: () => void;
  onSentBack: (updated: AuditProgramme) => void;
}) {
  const [comments, setComments] = useState("");
  const review = useReviewAuditProgramme();
  const { toast } = useToast();
  const sendBack = () => {
    if (!comments.trim()) return;
    review.mutate({ id: item.id, data: { decision: "send_back", comments: comments.trim(), submissionToken: item.submissionToken ?? undefined } }, {
      onSuccess: updated => { onSentBack(updated); onClose(); },
      onError: e => toast({ title: "Unable to send back schedule", description: errorText(e), variant: "destructive" }),
    });
  };
  return <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{workflowConfirmationMessage("send_back", `"${item.title}"`).title}</DialogTitle>
        <DialogDescription>{workflowConfirmationMessage("send_back", `"${item.title}"`).description} Provide the required remarks.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2 py-2">
        <Label htmlFor="schedule-send-back-comments">Send-back remarks *</Label>
        <Textarea id="schedule-send-back-comments" value={comments} onChange={event => setComments(event.target.value)} rows={6} autoFocus/>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={sendBack} disabled={review.isPending || !comments.trim()}>Yes, send back</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ProgrammeWithdrawButton({ item, onWithdrawn }: { item: AuditProgramme; onWithdrawn: (updated: AuditProgramme) => void }) {
  const [submissionToken, setSubmissionToken] = useState<string | null>(null);
  const withdraw = useWithdrawAuditProgramme();
  const { toast } = useToast();
  const qc = useQueryClient();
  if (!item.canWithdraw || !item.submissionToken) return null;
  const confirm = () => {
    if (!submissionToken) return;
    withdraw.mutate({ id: item.id, data: { submissionToken } }, {
      onSuccess: updated => {
        setSubmissionToken(null);
        void qc.invalidateQueries({ queryKey: [`/api/audit/programmes/${item.id}/activity`] });
        onWithdrawn(updated);
      },
      onError: error => {
        setSubmissionToken(null);
        void refreshAuditScheduleQueries(qc, item.id);
        toast({ title: "Unable to withdraw schedule", description: errorText(error), variant: "destructive" });
      },
    });
  };
  return <>
    <Button variant="outline" size="sm" onClick={() => setSubmissionToken(item.submissionToken ?? null)}>Withdraw</Button>
    <Dialog open={!!submissionToken} onOpenChange={open => { if (!open && !withdraw.isPending) setSubmissionToken(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Withdraw audit schedule?</DialogTitle>
          <DialogDescription>“{item.title}” will return to its status before submission. Any approvals from this submission will remain in the audit log but will not carry over when you submit again.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={withdraw.isPending} onClick={() => setSubmissionToken(null)}>Cancel</Button>
          <Button disabled={withdraw.isPending} onClick={confirm}>{withdraw.isPending ? "Withdrawing…" : "Withdraw schedule"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

function ProgrammeDetailsDialog({ item, onClose }: { item: AuditProgramme; onClose: () => void }) {
  return <Dialog open onOpenChange={isOpen => !isOpen && onClose()}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>Audit Schedule details</DialogTitle>
        <DialogDescription>Schedule dates and current Audit Team Lead selection.</DialogDescription>
      </DialogHeader>
      <dl className="grid gap-4 py-2 sm:grid-cols-2">
        <div className="sm:col-span-2"><dt className="text-sm text-muted-foreground">Audit Title</dt><dd className="font-medium">{item.title}</dd></div>
        <div><dt className="text-sm text-muted-foreground">From Date</dt><dd className="font-medium">{date(item.fromDate)}</dd></div>
        <div><dt className="text-sm text-muted-foreground">To Date</dt><dd className="font-medium">{date(item.toDate)}</dd></div>
        <div className="sm:col-span-2">
          <dt className="text-sm text-muted-foreground">Audit Team Leads</dt>
          <dd className="mt-1">{item.teamLeadNames.length
            ? <ul className="list-inside list-disc space-y-1">{(item.teamLeadUsers?.length
              ? item.teamLeadUsers.map(user => auditUserLabel(user.fullName, user.email))
              : item.teamLeadNames).map((name, index) => <li key={`${index}-${name}`}>{name}</li>)}</ul>
            : <span className="text-muted-foreground">Not recorded for this older schedule</span>}</dd>
        </div>
      </dl>
      <DialogFooter><Button onClick={onClose}>Close</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ProgrammeTeamLeadsDialog({ item, onClose, onSaved }: {
  item: AuditProgramme; onClose: () => void; onSaved: (updated: AuditProgramme) => void;
}) {
  const [selected, setSelected] = useState<string[]>(item.teamLeadIds);
  const leads = useListAuditTeamLeads();
  const update = useUpdateAuditProgrammeTeamLeads();
  const { toast } = useToast();
  const available = leads.data ?? [];
  const selectedUsers = selected.map(id => {
    const person = available.find(user => user.id === id) ?? item.teamLeadUsers?.find(user => user.id === id);
    return {
      id, name: person ? auditUserLabel(person.fullName, person.email)
        : item.teamLeadNames[item.teamLeadIds.indexOf(id)] ?? `User unavailable (${id.slice(0, 8)})`,
    };
  });
  const save = () => {
    if (!selected.length) return;
    if (selected.some(id => !item.teamLeadIds.includes(id) && !available.some(user => user.id === id))) return;
    update.mutate({ id: item.id, data: { teamLeadIds: selected } }, {
      onSuccess: updated => { onSaved(updated); onClose(); },
      onError: error => toast({ title: "Unable to update Audit Team Leads", description: errorText(error), variant: "destructive" }),
    });
  };
  return <Dialog open onOpenChange={open => !open && !update.isPending && onClose()}>
    <DialogContent className="max-w-lg">
      <DialogHeader><DialogTitle>Manage Audit Team Leads</DialogTitle><DialogDescription>Change the selected leads for this approved Audit Schedule. Leads assigned to active Audit Plans cannot be removed.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <div><Label>Selected Audit Team Leads</Label>
          <ul className="mt-2 space-y-2">{selectedUsers.map(user => <li key={user.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"><span>{user.name}</span><Button size="sm" variant="ghost" aria-label={`Remove ${user.name}`} disabled={selected.length <= 1 || update.isPending} onClick={() => setSelected(current => current.filter(id => id !== user.id))}><Trash2 className="size-4"/></Button></li>)}</ul>
        </div>
        <div><Label>Add Audit Team Lead</Label>
          {leads.isLoading ? <p className="mt-2 text-sm text-muted-foreground">Loading eligible leads…</p> : leads.isError ? <p className="mt-2 text-sm text-destructive">Unable to load eligible leads. Close and reopen to retry.</p> : <><SearchableSelectionList label="Search eligible Audit Team Leads" className="mt-2">{available.filter(user => !selected.includes(user.id)).map(user => <Button key={user.id} type="button" variant="outline" className="w-full justify-start" disabled={update.isPending} onClick={() => setSelected(current => [...current, user.id])}><Plus className="mr-2 size-4"/>{auditTeamLeadLabel(user)}{user.designation ? ` — ${user.designation}` : ""}</Button>)}</SearchableSelectionList>{available.every(user => selected.includes(user.id)) && <p className="text-sm text-muted-foreground">All eligible leads are selected.</p>}</>}
        </div>
      </div>
      <DialogFooter><Button variant="outline" disabled={update.isPending} onClick={onClose}>Cancel</Button><Button disabled={update.isPending || leads.isLoading || leads.isError || !selected.length || selected.join(",") === item.teamLeadIds.join(",")} onClick={save}>{update.isPending ? "Saving…" : "Save Team Leads"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Programmes() {
  const permissions = useAuditCapabilities();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState<ProgrammeSubmission>();
  const [sendingBack, setSendingBack] = useState<AuditProgramme>();
  const [viewingDetails, setViewingDetails] = useState<AuditProgramme>();
  const [managingLeads, setManagingLeads] = useState<AuditProgramme>();
  const query = useListAuditProgrammes({ page, limit: PAGE_SIZE });
  const qc = useQueryClient();
  const { toast } = useToast();
  const review = confirmedWorkflowMutation(useReviewAuditProgramme(), variables => ({ action: variables.data.decision, document: "this audit schedule" }));
  const remove = useDeleteAuditProgramme();
  const done = (message: string, updated?: AuditProgramme) => {
    if (updated) {
      qc.setQueryData(getGetAuditProgrammeQueryKey(updated.id), updated);
      qc.setQueriesData<AuditProgrammePage>({ queryKey: getListAuditProgrammesQueryKey() }, current =>
        current ? { ...current, items: current.items.map(item => item.id === updated.id ? updated : item) } : current);
    }
    void qc.invalidateQueries({ queryKey: getListAuditProgrammesQueryKey() });
    void qc.invalidateQueries({ queryKey: ["/api/audit/schedules"] });
    void qc.invalidateQueries({ queryKey: ["/api/audit/programmes"] });
    void qc.invalidateQueries({ queryKey: ["/api/audit/my-actions"] });
    toast({ title: message });
  };
  return <div className="space-y-5">
    <PageHeader title="Annual programmes" description="Create, submit, review and manage annual audit programmes" action={<Button disabled={!permissions.canCreateProgramme} onClick={() => setOpen(true)}><Plus className="mr-2 size-4"/>New Schedule</Button>} />
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>New Schedule</DialogTitle></DialogHeader><ProgrammeForm onClose={() => setOpen(false)} /></DialogContent></Dialog>
    {submitting && <ProgrammeSubmitDialog key={submitting.id} item={submitting} onClose={() => setSubmitting(undefined)} onSubmitted={updated => done("Audit schedule submitted", updated)}/>}
    {sendingBack && <ProgrammeSendBackDialog key={sendingBack.id} item={sendingBack} onClose={() => setSendingBack(undefined)} onSentBack={updated => done("Audit schedule sent back", updated)}/>}
    {viewingDetails && <ProgrammeDetailsDialog item={query.data?.items.find(item => item.id === viewingDetails.id) ?? viewingDetails} onClose={() => setViewingDetails(undefined)}/>}
    {managingLeads && <ProgrammeTeamLeadsDialog item={query.data?.items.find(item => item.id === managingLeads.id) ?? managingLeads} onClose={() => setManagingLeads(undefined)} onSaved={updated => done("Audit Team Leads updated", updated)}/>}
    <State loading={query.isLoading} error={query.error} empty={!(query.data?.items?.length)} label="No audit schedules found." />
    {!!query.data?.items?.length && <Card><Table><TableHeader><TableRow><TableHead>Audit schedule</TableHead><TableHead>Dates</TableHead><TableHead>Audits</TableHead><TableHead>Status</TableHead><TableHead>Pending approver</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
      {query.data.items.map(item => <TableRow key={item.id}><TableCell><Button variant="link" className="h-auto p-0 text-left font-semibold" asChild><Link href={`/audit/schedules/${item.id}`}>{item.title}</Link></Button><div className="text-xs text-muted-foreground">Annual programme</div></TableCell><TableCell>{date(item.fromDate)} – {date(item.toDate)}</TableCell><TableCell>{item.childCount}</TableCell><TableCell><Badge variant={workflowTone(item.workflowState)}>{item.workflowState}</Badge></TableCell><TableCell>{item.workflowState === "Submitted" ? <><div className="font-medium">{item.currentApproverUsers?.length ? item.currentApproverUsers.map(user => auditUserLabel(user.fullName, user.email)).join(", ") : item.currentApproverNames.length ? item.currentApproverNames.join(", ") : "No active assignee"}</div><div className="text-xs text-muted-foreground">{item.currentApprovalRole ?? "Approval role unavailable"}</div></> : "—"}</TableCell><TableCell><div className="flex justify-end gap-1">
        {item.id !== "legacy" && <Button size="sm" variant="outline" onClick={() => setViewingDetails(item)}><Info className="mr-1 size-4"/>Details</Button>}
        {item.id !== "legacy" && <ScheduleActivityButton id={item.id} title={item.title} programme/>}
        {item.canManageTeamLeads && <Button size="sm" variant="outline" onClick={() => setManagingLeads(item)}>Manage Team Leads</Button>}
        {item.id !== "legacy" && item.canSubmit && <Button size="sm" disabled={item.childCount === 0 || !!submitting} onClick={() => setSubmitting(item)}>{item.workflowState === "Sent Back" ? "Resubmit" : "Submit"}</Button>}
        <ProgrammeWithdrawButton item={item} onWithdrawn={updated => done(`Audit schedule withdrawn to ${updated.workflowState}`, updated)}/>
        {item.id !== "legacy" && item.workflowState === "Submitted" && item.canReview && <><Button size="sm" onClick={() => review.mutate({ id: item.id, data: { decision: "approve", submissionToken: item.submissionToken ?? undefined } }, { onSuccess: updated => done("Audit schedule approved", updated), onError: e => toast({ title: "Unable to approve schedule", description: errorText(e), variant: "destructive" }) })}>Approve</Button><Button size="sm" variant="outline" onClick={() => setSendingBack(item)}>Send back</Button></>}
        {item.id !== "legacy" && <Button size="icon" variant="ghost" aria-label={`Delete ${item.title}`} title={item.workflowState === "Approved" ? "Approved audit schedules cannot be deleted" : item.childCount > 0 ? "Audit schedules with child audits cannot be deleted" : "Delete audit schedule"} disabled={!permissions.can("schedules", "delete") || item.workflowState === "Approved" || item.childCount > 0 || remove.isPending} onClick={() => window.confirm("Delete this audit schedule?") && remove.mutate({ id: item.id }, { onSuccess: () => done("Audit schedule deleted"), onError: e => toast({ title: "Unable to delete audit schedule", description: errorText(e), variant: "destructive" }) })}><Trash2 className="size-4"/></Button>}
      </div></TableCell></TableRow>)}
    </TableBody></Table><CardContent><Pager page={page} total={query.data?.total ?? 0} onPage={setPage} /></CardContent></Card>}
  </div>;
}

function Schedules() {
  const permissions = useAuditCapabilities();
  const { parentId = "" } = useParams<{ parentId: string }>();
  const focusId = new URLSearchParams(window.location.search).get("focusSchedule") ?? "";
  const [page, setPage] = useState(1); const [search, setSearch] = useState(""); const [editing, setEditing] = useState<AuditSchedule | undefined>(); const [open, setOpen] = useState(false); const [displaying, setDisplaying] = useState<AuditSchedule | undefined>();
  const [submitting, setSubmitting] = useState<ProgrammeSubmission>();
  const [sendingProgrammeBack, setSendingProgrammeBack] = useState<AuditProgramme>();
  const [viewMode, setViewMode] = useState<"list" | "gantt">("list");
  const [onlyPostApprovalAdditions, setOnlyPostApprovalAdditions] = useState(false);
  const [showProgrammeDetails, setShowProgrammeDetails] = useState(false);
  const [showLeadManager, setShowLeadManager] = useState(false);
  const [planning, setPlanning] = useState<AuditSchedule | undefined>();
  const register = useScheduleRegister(parentId); const [filters, setFiltersState] = useState<RegisterFilters>(EMPTY_FILTERS); const setFilters = (next: RegisterFilters) => { setFiltersState(next); setPage(1); }; const planSchedules = useListAuditPlans({ page: 1, limit: 100 }, { query: { enabled: permissions.canRead("plans"), queryKey: ["/api/audit/plans", { page: 1, limit: 100 }] } }); const qc = useQueryClient(); const { toast } = useToast();
  const focused = useGetAuditSchedule(focusId, { query: { enabled: !!focusId, queryKey: ["/api/audit/schedules", focusId] } });
  const programme = useGetAuditProgramme(parentId, { query: { enabled: parentId !== "legacy" && !!parentId, queryKey: getGetAuditProgrammeQueryKey(parentId) } });
  const allChildren = useListAuditSchedules({ page: 1, limit: 200, parentId });
  const projects = useListPlatformProjects({ page: 1, limit: 200 });
  const departments = useLov("departments");
  const create = useCreateAuditSchedule();
  const fileInput = useRef<HTMLInputElement>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const remove = useDeleteAuditSchedule(); const review = confirmedWorkflowMutation(useReviewAuditSchedule(), variables => ({ action: variables.data.decision, document: "this child audit schedule" }));
  const reviewProgramme = confirmedWorkflowMutation(useReviewAuditProgramme(), variables => ({ action: variables.data.decision, document: "this audit schedule" }));
  const occupiedScheduleIds = new Set((planSchedules.data?.items ?? []).map(plan => plan.scheduleId));
  const allItems = (register.schedules.data ?? [])
    .map(schedule => occupiedScheduleIds.has(schedule.id) ? { ...schedule, hasPlan: true } : schedule);
  const filtered = filterSchedules(allItems, filters, register.lookups).filter(x =>
    x.title.toLowerCase().includes(search.toLowerCase()) && (!onlyPostApprovalAdditions || x.postApprovalAddition));
  const paged = paginate(filtered, page, PAGE_SIZE);
  const items = paged.rows;
  const done = (message: string) => { void refreshAuditScheduleQueries(qc, parentId); qc.invalidateQueries({ queryKey: ["/api/audit/my-actions"] }); toast({ title: message }); };
  const parentSubmitted = programme.data?.workflowState === "Submitted";
  const programmeSubmitted = (updated: AuditProgramme) => {
    qc.setQueryData(getGetAuditProgrammeQueryKey(parentId), updated);
    done("Audit schedule submitted");
  };
  const sendBack = (id: string) => { const comments = window.prompt("Send-back remarks (required)"); if (comments?.trim()) review.mutate({ id, data: { decision: "send_back", comments } }, { onSuccess: () => done("Schedule sent back") }); };
  const range = parentId !== "legacy" && programme.data ? { fromDate: programme.data.fromDate.slice(0, 10), toDate: programme.data.toDate.slice(0, 10) } : undefined;
  const download = async () => {
    setDownloading(true);
    try {
      const first = await listAuditSchedules({ page: 1, limit: 200, parentId });
      const children = [...first.items];
      for (let nextPage = 2; children.length < first.total; nextPage += 1) {
        const next = await listAuditSchedules({ page: nextPage, limit: 200, parentId });
        children.push(...next.items);
        if (!next.items.length) break;
      }
      if (viewMode === "gantt") {
        const signatories = parentId !== "legacy" ? await getAuditProgrammeSignatories(parentId) as ProgrammeSignatories : undefined;
        await programmePdfDownload(children, `audit-programme-${parentId}.pdf`, programme.data?.title ?? "", signatories);
      }
      else {
        const [auditTypes, auditCategories, processOwners, departmentLov, firstProjects] = await Promise.all([
          getMasterDataLov("audit_types"), getMasterDataLov("audit_categories"),
          listAuditProcessProductOwners(), getMasterDataLov("departments"),
          listPlatformProjects({ page: 1, limit: 200 }),
        ]);
        const projectRows = [...firstProjects.items];
        for (let nextPage = 2; projectRows.length < firstProjects.total; nextPage += 1) {
          const next = await listPlatformProjects({ page: nextPage, limit: 200 });
          projectRows.push(...next.items);
          if (!next.items.length) break;
        }
        await downloadScheduleWorkbook(children, `audit-schedule-${parentId}.xlsx`, {
          auditTypes: auditTypes.values, auditCategories: auditCategories.values,
          processOwners: [...new Set(processOwners.map(user => user.fullName))].map(name => ({ value: name, label: name })),
          departments: departmentLov.values,
          projects: projectRows,
        }, range);
      }
    } catch (error) {
      toast({ title: "Unable to download audit schedule", description: errorText(error), variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };
  const loadFile = async (file: File) => {
    setLoadingFile(true);
    const failures: string[] = []; let created = 0;
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
      const first = workbook.Sheets[workbook.SheetNames[0]];
      const formulaCell = first && Object.entries(first).find(([address, cell]) =>
        !address.startsWith("!") && Boolean((cell as XLSX.CellObject).f));
      if (formulaCell) {
        toast({ title: "Formula cells are not supported", description: `Replace the formula in cell ${formulaCell[0]} with its displayed value and load the file again.`, variant: "destructive" });
        return;
      }
      const rows = first ? XLSX.utils.sheet_to_json<Record<string, unknown>>(first, { defval: "" }) : [];
      if (!rows.length) { toast({ title: "No data rows found", variant: "destructive" }); return; }
      const auditCategories = await getMasterDataLov("audit_categories");
      const eligibleOwners = new Set((await listAuditProcessProductOwners()).map(user => user.fullName));
      const firstProjects = await listPlatformProjects({ page: 1, limit: 200 });
      const projectRows = [...firstProjects.items];
      for (let nextPage = 2; projectRows.length < firstProjects.total; nextPage += 1) {
        const next = await listPlatformProjects({ page: nextPage, limit: 200 });
        projectRows.push(...next.items);
        if (!next.items.length) break;
      }
      for (let index = 0; index < rows.length; index += 1) {
        const source = rows[index]; const mapped: Record<string, unknown> = {};
        Object.entries(source).forEach(([key, value]) => { const target = scheduleFieldForHeader(key); if (target) mapped[target] = value; });
        const departmentProjectText = String(mapped.departmentProject ?? "").trim();
        const importedAuditTypes = String(mapped.auditTypes).split(",").map(value => value.trim()).filter(Boolean);
        const isImportedProcessAudit = importedAuditTypes.includes(PROCESS_AUDIT_TYPE);
        const project = isImportedProcessAudit ? undefined : resolveScheduleProject(projectRows, departmentProjectText);
        const department = isImportedProcessAudit
          ? departments.options.find(item => item.value === departmentProjectText || item.label === departmentProjectText)
          : undefined;
        const dateOptions = importDateOptions(Object.keys(rows[0] ?? {}), { date1904: !!workbook.Workbook?.WBProps?.date1904 });
        const start = parseSpreadsheetDate(mapped.plannedStartDate, dateOptions); const end = parseSpreadsheetDate(mapped.plannedEndDate, dateOptions);
        const required = ["auditTypes", "auditCategory", "departmentProject", "title", "processProductOwner", "plannedStartDate", "plannedEndDate"];
        const missing = required.filter(key => !String(mapped[key] ?? "").trim());
        if (missing.length) { failures.push(`row ${index + 2}: missing ${missing.join(", ")}`); continue; }
        const categoryError = scheduleCategoryLinkError(auditCategories.values, importedAuditTypes, String(mapped.auditCategory).trim());
        if (categoryError) { failures.push(`row ${index + 2}: ${categoryError}`); continue; }
        if (!eligibleOwners.has(String(mapped.processProductOwner).trim())) { failures.push(`row ${index + 2}: Process / Product Owner must be an active Audit user with Product / Process Owner authorization`); continue; }
        if (!start || !end) { failures.push(`row ${index + 2}: From Date and To Date must be valid calendar dates in ${dateOptions.dateFormat} format`); continue; }
        if (isImportedProcessAudit && !department) { failures.push(`row ${index + 2}: Department / Project must be an active department value or exact name`); continue; }
        if (!isImportedProcessAudit && !project) { failures.push(`row ${index + 2}: Department / Project must be an active project choice, code, or exact name`); continue; }
        if (end < start) { failures.push(`row ${index + 2}: To Date must be on or after From Date`); continue; }
        if (range && (start < range.fromDate || end > range.toDate)) { failures.push(`row ${index + 2}: dates must be within ${range.fromDate} and ${range.toDate}`); continue; }
        const rowParentId = parentId === "legacy" ? null : parentId;
        const dataWithoutId = {
          parentId: rowParentId, year: Number(start.slice(0, 4)),
          title: String(mapped.title), projectIds: project ? [project.id] : [], auditTypes: importedAuditTypes,
          auditCategory: String(mapped.auditCategory), departmentProject: department?.label ?? project?.name ?? "", location: String(mapped.location ?? ""),
          processProductOwner: String(mapped.processProductOwner), plannedStartDate: start, plannedEndDate: end,
          qaqcReference: "", auditNumber: "",
          qaqcScope: "System and Process audits against ISO 9001:2015", qaqcClauses: "ISO 9001 — All clauses",
          remarks: String(mapped.remarks ?? ""), l1Name: "", l1ReviewStatus: "Pending" as const,
          l1ReviewComments: "", l1Attachments: [], l2Name: "", l2ReviewStatus: "Pending" as const, l2ReviewComments: "",
          l2Attachments: [], memoDescription: "", memoCirculation: "", ownerId: "", workflowState: "Draft",
        };
        const data: AuditSchedule = {
          ...dataWithoutId,
          id: await stableScheduleId(parentId, dataWithoutId),
          currentApprovalRole: null,
          approvalRoles: [],
          canReview: false,
        } as AuditSchedule;
        try { await create.mutateAsync({ data }); created += 1; } catch (error) { failures.push(`row ${index + 2}: ${errorText(error)}`); }
      }
      void refreshAuditScheduleQueries(qc, parentId);
      toast({
        title: `Loaded ${created} audit${created === 1 ? "" : "s"}${failures.length ? `; ${failures.length} failed` : ""}`,
        description: failures.length ? failures.join("; ") : "Every data row was created successfully.",
        variant: failures.length ? "destructive" : "default",
      });
    } catch (error) { toast({ title: "Unable to read audit file", description: errorText(error), variant: "destructive" }); }
    finally { setLoadingFile(false); if (fileInput.current) fileInput.current.value = ""; }
  };
  const programmePending = parentId !== "legacy" && (programme.isLoading || !programme.data);
  return <div className="space-y-5"><PageHeader title="Audits in schedule" description="Build, submit and approve audits in this programme" action={<div className="flex flex-wrap gap-2">
    {parentId !== "legacy" && <Button variant="outline" onClick={() => setShowProgrammeDetails(true)} disabled={!programme.data}><Info className="mr-2 size-4"/>Schedule details</Button>}
    {programme.data?.canManageTeamLeads && <Button variant="outline" onClick={() => setShowLeadManager(true)}>Manage Team Leads</Button>}
    <Button variant="outline" onClick={() => void download()} disabled={!permissions.canExport("schedules") || allChildren.isLoading || downloading || programmePending}><Download className="mr-2 size-4"/>{downloading ? "Downloading…" : "Download"}</Button>
    <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={!permissions.can("schedules", "create_edit") || loadingFile || projects.isLoading || programmePending || parentSubmitted}><Upload className="mr-2 size-4"/>{loadingFile ? "Loading…" : "Load"}</Button>
    <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" disabled={!permissions.can("schedules", "create_edit")} className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void loadFile(file); }}/>
    {parentId !== "legacy" && programme.data?.canSubmit && <Button variant="outline" disabled={!permissions.can("schedules", "submit") || programmePending || !programme.data.childCount || !!submitting} onClick={() => setSubmitting(programme.data)}>{programme.data.workflowState === "Sent Back" ? "Resubmit" : "Submit"}</Button>}
    {programme.data && <ProgrammeWithdrawButton item={programme.data} onWithdrawn={updated => {
      qc.setQueryData(getGetAuditProgrammeQueryKey(parentId), updated);
      if (focusId) void qc.invalidateQueries({ queryKey: ["/api/audit/schedules", focusId] });
      done(`Audit schedule withdrawn to ${updated.workflowState}`);
    }}/>}
    {programme.data?.workflowState === "Submitted" && programme.data.canReview && <><Button disabled={reviewProgramme.isPending} onClick={() => reviewProgramme.mutate({ id: parentId, data: { decision: "approve", submissionToken: programme.data?.submissionToken ?? undefined } }, { onSuccess: updated => { qc.setQueryData(getGetAuditProgrammeQueryKey(parentId), updated); done("Audit schedule approved"); }, onError: e => toast({ title: "Unable to approve schedule", description: errorText(e), variant: "destructive" }) })}>Approve schedule</Button><Button variant="outline" onClick={() => setSendingProgrammeBack(programme.data)}>Send back</Button></>}
    <Button disabled={!permissions.can("schedules", "create_edit") || programmePending || parentSubmitted} title={parentSubmitted ? "New audits cannot be created while the audit schedule is submitted" : undefined} onClick={() => { setEditing(undefined); setOpen(true); }}><Plus className="mr-2 size-4"/>New Audit</Button>
  </div>}/>
    {showProgrammeDetails && programme.data && <ProgrammeDetailsDialog item={programme.data} onClose={() => setShowProgrammeDetails(false)}/>}
    {showLeadManager && programme.data && <ProgrammeTeamLeadsDialog item={programme.data} onClose={() => setShowLeadManager(false)} onSaved={updated => { qc.setQueryData(getGetAuditProgrammeQueryKey(parentId), updated); done("Audit Team Leads updated"); }}/>}
    {focusId && <Card><CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
      {focused.isLoading ? <p>Loading action item…</p> : focused.error ? <p className="text-destructive">{errorText(focused.error)}</p> : focused.data && focused.data.parentId === (parentId === "legacy" ? null : parentId) ? <>
        <div><p className="text-xs font-semibold uppercase text-muted-foreground">Your action item</p><p className="font-semibold">{focused.data.title}</p><Badge variant={workflowTone(focused.data.workflowState)}>{focused.data.workflowState}</Badge></div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setDisplaying(focused.data)}>Display</Button>
          {["Draft", "Sent Back"].includes(focused.data.workflowState) && focused.data.ownerId && <>
            <Button variant="outline" onClick={() => { setEditing(focused.data); setOpen(true); }}>Edit</Button>
          </>}
          {focused.data.workflowState === "Submitted" && focused.data.canReview && <>
            <Button disabled={review.isPending} onClick={() => review.mutate({ id: focused.data.id, data: { decision: "approve" } }, { onSuccess: () => done("Schedule approved"), onError: e => toast({ title: "Unable to approve schedule", description: errorText(e), variant: "destructive" }) })}>Approve</Button>
            <Button variant="outline" onClick={() => sendBack(focused.data.id)}>Send back</Button>
          </>}
        </div>
      </> : <p className="text-muted-foreground">This action item is no longer available in this schedule.</p>}
    </CardContent></Card>}
    {submitting && <ProgrammeSubmitDialog key={submitting.id} item={submitting} onClose={() => setSubmitting(undefined)} onSubmitted={programmeSubmitted}/>}
    {sendingProgrammeBack && <ProgrammeSendBackDialog key={sendingProgrammeBack.id} item={sendingProgrammeBack} onClose={() => setSendingProgrammeBack(undefined)} onSentBack={updated => { qc.setQueryData(getGetAuditProgrammeQueryKey(parentId), updated); done("Audit schedule sent back"); }}/>}
    <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
      <Input placeholder="Search audit titles…" data-testid="input-search-schedules" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="max-w-sm"/>
      <div className="flex items-center gap-1 rounded-lg border p-1 bg-muted/40 shrink-0">
        <Button variant={viewMode === "list" ? "secondary" : "ghost"} size="sm" className="h-8 px-4 font-medium" onClick={() => setViewMode("list")}><FileText className="mr-2 size-4"/>List</Button>
        <Button variant={viewMode === "gantt" ? "secondary" : "ghost"} size="sm" className="h-8 px-4 font-medium" onClick={() => setViewMode("gantt")}><CalendarDays className="mr-2 size-4"/>Programme</Button>
      </div>
    </div>
     <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>{editing ? "Edit audit" : "Create audit"}</DialogTitle></DialogHeader><ScheduleForm initial={editing} parentId={parentId === "legacy" ? undefined : parentId} parentRange={range} onClose={() => setOpen(false)}/></DialogContent></Dialog>
    <Dialog open={!!planning} onOpenChange={isOpen => !isOpen && setPlanning(undefined)}><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>Create Audit Plan</DialogTitle></DialogHeader>{planning && <PlanForm schedules={[planning]} presetSchedule={planning} presetProgramme={programme.data} onClose={() => setPlanning(undefined)}/>}</DialogContent></Dialog>
    <Dialog open={!!displaying} onOpenChange={isOpen => !isOpen && setDisplaying(undefined)}><DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">{displaying && <ScheduleDisplay schedule={displaying} onClose={() => setDisplaying(undefined)}/>}</DialogContent></Dialog>
    {!register.loading && !register.error && <ScheduleRegisterFilters items={allItems} filters={filters} onChange={setFilters} lookups={register.lookups} typeLabels={register.typeLabels} categoryLabels={register.categoryLabels} masterErrors={register.masterErrors}
      postApprovalFilter={parentId === "legacy" ? undefined : { checked: onlyPostApprovalAdditions, onChange: checked => { setOnlyPostApprovalAdditions(checked); setPage(1); } }}/>}
    {register.error ? <Card className="border-destructive"><CardContent className="flex flex-col items-center gap-3 py-10 text-center text-destructive"><p>{errorText(register.error)}</p><Button variant="outline" onClick={() => void register.schedules.refetch()}>Retry</Button></CardContent></Card> : <State loading={register.loading} error={null} empty={!items.length} label={allItems.length ? "No audits match these filters." : "No records found."}/>}
    {items.length > 0 && viewMode === "list" && <Card className="overflow-hidden"><ScheduleRegisterTable rows={items} lookups={register.lookups} typeLabels={register.typeLabels} categoryLabels={register.categoryLabels} renderTitle={item => <><Button variant="link" className="h-auto p-0 text-left font-semibold" onClick={() => setDisplaying(item)}>{item.title}</Button><div className="text-xs text-muted-foreground">{item.currentApprovalRole ? `Pending ${item.currentApprovalRole}` : item.year}</div>{item.postApprovalAddition && <div className="mt-1"><PostApprovalAdditionBadge schedule={item}/></div>}</>} renderStatus={item => <div className="flex flex-wrap gap-1"><Badge variant={workflowTone(item.workflowState)}>{item.workflowState}</Badge><FeasibilityBadge decision={item.feasibilityDecision}/></div>} renderActions={item => <div className="flex justify-end gap-1">
      <Button size="sm" variant="outline" onClick={() => setDisplaying(item)}>Display</Button>
      <ScheduleActivityButton id={item.id} title={item.title}/>
      {item.workflowState === "Draft" && <Button disabled={!permissions.can("schedules", "create_edit")} size="sm" variant="outline" onClick={() => { setEditing(item); setOpen(true); }}>Edit</Button>}
      {item.feasibilityFeedback && <Button size="icon" variant="ghost" aria-label={`View feasibility feedback for ${item.title}`} title="View Remarks / Feedback" onClick={() => setDisplaying(item)}><Info className="size-4"/></Button>}
      {item.workflowState === "Approved" && <Button size="sm" title={!item.parentId ? "New Plans require an audit belonging to a New Schedule" : parentSubmitted ? "New plans cannot be created while the audit schedule is submitted" : item.hasPlan ? "An Audit Plan already exists for this Audit Schedule" : item.feasibilityDecision === "cancelled" ? "This audit was cancelled and cannot be planned" : "Create Audit Plan"} disabled={!item.parentId || parentSubmitted || item.hasPlan || item.feasibilityDecision === "cancelled"} onClick={() => setPlanning(item)}><Plus className="mr-2 size-4"/>New Plan</Button>}
      {item.workflowState === "Submitted" && item.canReview && <><Button size="sm" onClick={() => review.mutate({ id: item.id, data: { decision: "approve" } }, { onSuccess: () => done("Schedule approved") })}>Approve</Button><Button size="sm" variant="outline" onClick={() => sendBack(item.id)}>Send back</Button></>}
      <Button size="icon" variant="ghost" aria-label={`Delete ${item.title}`} title={item.workflowState === "Approved" ? "Approved child audits cannot be deleted" : "Delete child audit"} disabled={!permissions.can("schedules", "delete") || item.workflowState === "Approved" || remove.isPending} onClick={() => window.confirm("Delete this child audit?") && remove.mutate({ id: item.id }, { onSuccess: () => done("Child audit deleted"), onError: e => toast({ title: "Unable to delete child audit", description: errorText(e), variant: "destructive" }) })}><Trash2 className="size-4"/></Button>
    </div>}/><CardContent><Pager page={paged.page} total={filtered.length} onPage={setPage}/></CardContent></Card>}
    {items.length > 0 && viewMode === "gantt" && <div className="space-y-4"><ScheduleGantt items={items} onDisplay={setDisplaying} onEdit={item => { setEditing(item); setOpen(true); }} onNewPlan={setPlanning} planCreationDisabled={parentSubmitted}/><Card className="bg-transparent border-none shadow-none"><CardContent className="p-0"><Pager page={paged.page} total={filtered.length} onPage={setPage}/></CardContent></Card></div>}
  </div>;
}

function ScheduleDisplay({ schedule, onClose }: { schedule: AuditSchedule; onClose: () => void }) {
  const Field = ({ label, value }: { label: string; value?: string | null }) => <div><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm">{value?.trim() || "—"}</p></div>;
  return <><DialogHeader><DialogTitle>Audit Schedule</DialogTitle><p className="text-sm text-muted-foreground">Read-only audit details.</p></DialogHeader>
    <div className="space-y-6 py-2"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{schedule.title}</h2><p className="mt-1 text-sm text-muted-foreground">Schedule year {schedule.year}</p></div><Badge variant={workflowTone(schedule.workflowState)}>{schedule.workflowState}</Badge></div>
      {schedule.postApprovalAddition && <div className="rounded-lg border bg-muted/30 p-4">
        <PostApprovalAdditionBadge schedule={schedule}/>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Audit added on" value={formatDateTime(schedule.postApprovalAddition.addedAt)}/>
          <Field label="Audit added by" value={schedule.postApprovalAddition.addedBy ?? "Not recorded"}/>
          <Field label="Schedule approved on" value={schedule.postApprovalAddition.scheduleApprovedAt ? formatDateTime(schedule.postApprovalAddition.scheduleApprovedAt) : "Not recorded"}/>
        </div>
      </div>}
      {schedule.feasibilityFeedback && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><h3 className="font-medium text-amber-950">Audit feasibility feedback</h3><div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label="Decision" value={schedule.feasibilityDecision === "cancelled" ? "Audit cancelled" : "Audit to be rescheduled"}/><Field label="Recorded at" value={schedule.feasibilityRecordedAt ? formatDateTime(schedule.feasibilityRecordedAt) : null}/><div className="sm:col-span-2"><Field label="Remarks / Feedback" value={schedule.feasibilityFeedback}/></div></div></div>}
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2"><Field label="Audit type" value={schedule.auditTypes?.join(", ")}/><Field label="Audit category" value={schedule.auditCategory}/><Field label="Department / project" value={schedule.departmentProject}/><Field label="Process / product owner" value={schedule.processProductOwner}/><Field label="Planned dates" value={`${date(schedule.plannedStartDate)} – ${date(schedule.plannedEndDate)}`}/><Field label="Location" value={schedule.location}/><Field label="QA/QC reference" value={schedule.qaqcReference}/><Field label="Audit number / site visit no." value={schedule.auditNumber}/><Field label="QA/QC scope" value={schedule.qaqcScope}/><Field label="QA/QC clauses" value={schedule.qaqcClauses}/><Field label="Remarks" value={schedule.remarks}/></div>
    </div>
    <DialogFooter><Button onClick={onClose}>Close</Button></DialogFooter></>;
}

function PlanForm({ schedules, onClose, initial, presetSchedule, presetProgramme, readOnly: requestedReadOnly = false, queued = false, queuedOperation = "create" }: { schedules: AuditSchedule[]; onClose: () => void; initial?: AuditPlan; presetSchedule?: AuditSchedule; presetProgramme?: AuditProgramme; readOnly?: boolean; queued?: boolean; queuedOperation?: "create" | "update" }) {
  const permissions = useAuditCapabilities();
  const readOnly = requestedReadOnly || !permissions.can("plans", "create_edit");
  const [programmeId, setProgrammeId] = useState(presetSchedule?.parentId ?? "");
  const programmes = useQuery({
    queryKey: ["/api/audit/programmes", { purpose: "plan-source-options" }],
    queryFn: () => loadPlanOptionPages(page => listAuditProgrammes({ page, limit: 100, context: "plan" })),
    enabled: !initial && !readOnly && navigator.onLine,
  });
  const programmeAudits = useQuery({
    queryKey: ["/api/audit/schedules", { parentId: programmeId, purpose: "plan-source-options" }],
    queryFn: () => loadPlanOptionPages(page => listAuditSchedules({ page, limit: 100, parentId: programmeId, context: "plan" })),
    enabled: !initial && !readOnly && !!programmeId && navigator.onLine,
  });
  const [form, setForm] = useState<AuditPlan>(initial ? {
    ...initial, teamMemberIds: readOnly ? initial.teamMemberIds : auditTeamWithoutLead(initial.teamMemberIds, initial.leadAuditorId),
    auditMethods: initial.auditMethods ?? [], auditCriteria: initial.auditCriteria ?? [],
     activities: datedActivities(initial.activities ?? [{
      id: `legacy-${initial.id}`, section: initial.activitySection, remarks: initial.activityRemarks, auditeeId: initial.activityAuditeeId,
     }], initial.activityDateTime).map(activity =>
       activity.auditeeIds === undefined && !activity.auditeeId?.trim() && initial.auditeeUserIds?.length
         ? withActivityAuditees(activity, initial.auditeeUserIds)
         : activity),
  } : {
    id: crypto.randomUUID(), scheduleId: presetSchedule?.id ?? "", auditFeasible: true, auditTitle: presetSchedule?.title ?? "", leadAuditorId: "",
    teamMemberIds: [], auditeeId: "", auditeeUserIds: [], qaqcScope: "", auditTypes: [],
    auditMethods: [], auditCriteria: [], auditObjective: "",
    auditLanguage: "Verbal: English\nWriting: English", qaqcReference: presetSchedule?.qaqcReference ?? "", description: "",
    startDateTime: "", endDateTime: "", openingMeetingDateTime: "", closingMeetingDateTime: "",
    activitySection: "General Requirement", activityRemarks: "", activityAuditeeId: "",
    activities: [newPlanActivity()],
    activityDateTime: "", auditPlanCirculation: "", status: "Draft",
    ...(presetSchedule ? { qaqcScope: presetSchedule.qaqcScope ?? "", auditTypes: presetSchedule.auditTypes ?? [] } : {}),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feasibilityOpen, setFeasibilityOpen] = useState(false);
  const linkedSchedule = useGetAuditPlanSourceSchedule(form.scheduleId ?? "", {
    query: { enabled: !!form.scheduleId && navigator.onLine, staleTime: 0, refetchOnMount: "always", queryKey: getGetAuditPlanSourceScheduleQueryKey(form.scheduleId ?? "") },
  });
  const [feasibilityFeedback, setFeasibilityFeedback] = useState("");
  const [feasibilityError, setFeasibilityError] = useState("");
  const [feasibilityFromDate, setFeasibilityFromDate] = useState("");
  const [feasibilityToDate, setFeasibilityToDate] = useState("");
  const [feasibilityDateError, setFeasibilityDateError] = useState("");
  const [offlineContext, setOfflineContext] = useState<AuditPlanOfflineContext | null>(null);
  const numberPreviewParams = { scheduleId: form.scheduleId };
  const numberPreview = useGetAuditPlanNumberPreview(numberPreviewParams, {
    query: {
      queryKey: getGetAuditPlanNumberPreviewQueryKey(numberPreviewParams),
      enabled: !!form.scheduleId && !readOnly && (!initial || (queued && queuedOperation === "create")) && navigator.onLine,
      retry: false,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
    },
  });
  const fc = useFieldControls("audit", "plan");
  const fa = useFieldAccess("audit");
  const ro = (key: string) => fc.fieldProps(key).disabled || fa.readOnly("plan", key)
    || (key.startsWith("activityPlanned") && (fc.fieldProps("activityDateTime").disabled || fa.readOnly("plan", "activityDateTime")));
  const create = useCreateAuditPlan(); const update = useUpdateAuditPlan(); const recordFeasibility = useRecordAuditScheduleFeasibility(); const qc = useQueryClient(); const { toast } = useToast();
  const participantOnline = useParticipantConnectivity();
  const options = useGetAuditPlanOptions({ scheduleId: form.scheduleId }, { query: {
    queryKey: getGetAuditPlanOptionsQueryKey({ scheduleId: form.scheduleId }),
    enabled: !!form.scheduleId && participantOnline, staleTime: 0, refetchOnMount: "always",
  } });
  const auditeeRoles = useListAuditPlanNotificationRoles();
  const activityMaster = useLov("activities");
  const defaultedActivitySchedule = useRef<string | null>(initial?.scheduleId ?? null);
  useEffect(() => { void readAuditPlanContext().then(setOfflineContext).catch(() => undefined); }, []);
  useEffect(() => {
    const loadedSchedules = [...new Map([...schedules, ...(programmeAudits.data ?? [])].map(schedule => [schedule.id, schedule])).values()];
    if (loadedSchedules.length) {
      // Cache source records only. Old broad user snapshots are never eligibility.
      void cacheAuditPlanContext(loadedSchedules, []).then(() => readAuditPlanContext().then(setOfflineContext)).catch(() => undefined);
    }
  }, [options.data, schedules, programmeAudits.data]);
  const users = eligibleParticipantOptions(options.data, participantOnline, options.isError);
  const knownParticipantName = useParticipantNames([...(options.data?.users ?? []), ...(options.data?.historicalUsers ?? [])]);
  const participantName = (id: string) => knownParticipantName(id) ?? `Unavailable user (${id})`;
  const eligibilityUnavailable = !participantOnline || !form.scheduleId || options.isFetching || options.isError || !options.data;
  const auditeeOptions = withoutAuditTeam(eligibleParticipantOptions(
    options.data?.auditeeUsers ? { users: options.data.auditeeUsers } : undefined, participantOnline, options.isError,
  ), form.leadAuditorId, form.teamMemberIds, user => user.id);
  const effectiveSchedules = [...new Map([
    ...(!navigator.onLine ? offlineContext?.schedules ?? [] : []),
    ...schedules, ...(linkedSchedule.data ? [linkedSchedule.data] : []),
  ].map(schedule => [schedule.id, schedule])).values()];
  const sourceSchedules = !initial && navigator.onLine ? programmeAudits.data ?? [] : effectiveSchedules;
  const approvedSchedules = initial
    ? effectiveSchedules.filter(schedule => schedule.id === initial.scheduleId)
    : eligiblePlanAudits(sourceSchedules, programmeId);
  const programmeOptions = programmes.data
    ? programmes.data.filter(programme => programme.workflowState !== "Submitted").map(programme => ({ id: programme.id, title: programme.title }))
    : !navigator.onLine
      ? [...new Set(effectiveSchedules.map(schedule => schedule.parentId).filter((id): id is string => !!id))]
        .map(id => ({ id, title: `Cached schedule (${id})` }))
      : [];
  const selectedSchedule = linkedSchedule.data?.id === form.scheduleId ? linkedSchedule.data
    : sourceSchedules.find(schedule => schedule.id === form.scheduleId) ?? presetSchedule;
  const planDateRange = getAuditPlanDateRange(selectedSchedule?.plannedStartDate, selectedSchedule?.plannedEndDate);
  const linkedProgrammeId = selectedSchedule?.parentId ?? (!initial ? programmeId : undefined);
  const programmeFromList = programmes.data?.find(programme => programme.id === linkedProgrammeId);
  const linkedProgramme = useGetAuditProgramme(linkedProgrammeId ?? "", {
    query: { enabled: !!linkedProgrammeId && !programmeFromList && navigator.onLine, queryKey: getGetAuditProgrammeQueryKey(linkedProgrammeId ?? "") },
  });
  const parentProgramme = programmeFromList ?? linkedProgramme.data;
  const feasibilityRange: ProgrammeRange | undefined = parentProgramme?.fromDate && parentProgramme?.toDate
    ? { fromDate: parentProgramme.fromDate.slice(0, 10), toDate: parentProgramme.toDate.slice(0, 10) }
    : undefined;
  const leadUsers = selectedSchedule?.teamLeadIds == null
    ? users
    : users.filter(user => selectedSchedule.teamLeadIds?.includes(user.id)
      && options.data?.leadUsers?.some(lead => lead.id === user.id));
  const teamUsers = eligibleParticipantOptions(
    options.data ? { users: options.data.teamUsers ?? [] } : undefined,
    participantOnline, options.isError,
  ).filter(user => user.id !== form.leadAuditorId);
  const clearError = (...keys: string[]) => setErrors(current => {
    const next = { ...current };
    keys.forEach(key => delete next[key]);
    return next;
  });
  const set = (key: keyof AuditPlan, value: unknown) => {
    setForm(current => {
      const next = { ...current, [key]: value };
      if (key !== "leadAuditorId" && key !== "teamMemberIds") return next;
      const teamMemberIds = auditTeamWithoutLead(next.teamMemberIds, next.leadAuditorId);
      const auditeeUserIds = next.auditeeUserIds === undefined || ro("auditeeId")
        ? next.auditeeUserIds : withoutAuditTeam(next.auditeeUserIds, next.leadAuditorId, teamMemberIds, id => id);
      return {
        ...next,
        teamMemberIds,
        auditeeUserIds,
        ...(!initial && auditeeUserIds !== next.auditeeUserIds ? {
          activities: pruneActivityAuditees(next.activities ?? [], auditeeUserIds ?? []),
        } : {}),
      };
    });
    clearError(String(key), ...(key === "leadAuditorId" ? ["teamMemberIds", "auditeeUserIds"] : []));
  };
  const selectSchedule = (scheduleId: string) => {
    if (presetSchedule) return;
    const schedule = approvedSchedules.find(item => item.id === scheduleId);
    if (!schedule) return;
    if (form.scheduleId !== scheduleId) defaultedActivitySchedule.current = null;
    setForm(current => ({
      ...current, scheduleId, auditTitle: schedule.title, qaqcScope: schedule.qaqcScope ?? "",
      auditeeUserIds: current.scheduleId === scheduleId ? current.auditeeUserIds : [],
      auditTypes: schedule.auditTypes ?? [], qaqcReference: schedule.qaqcReference ?? "",
      activities: current.scheduleId === scheduleId ? current.activities : [newPlanActivity()],
    }));
    clearError("scheduleId", "auditTitle", "qaqcScope", "auditTypes", "qaqcReference", "leadAuditorId");
  };
  const selectProgramme = (id: string) => {
    if (presetSchedule) return;
    setProgrammeId(id);
    defaultedActivitySchedule.current = null;
    setForm(current => ({
      ...current, scheduleId: "", auditTitle: "", qaqcScope: "", auditTypes: [],
      auditeeUserIds: [],
      qaqcReference: "",
      activities: [newPlanActivity()],
    }));
    clearError("programmeId", "scheduleId", "auditTitle", "qaqcScope", "auditTypes", "qaqcReference", "leadAuditorId");
  };
  const selectedTeamNames = form.teamMemberIds.map(participantName);
  const selectedAuditeeIds = form.auditeeUserIds ?? [];
  const legacyAuditee = !(queued && queuedOperation === "create") && form.auditeeUserIds === undefined
    && !!form.auditeeRoleIds?.length && form.scheduleId === initial?.scheduleId;
  const legacyAuditeeNames = legacyAuditee ? form.auditeeRoleIds!.map(id => auditeeRoles.data?.find(role => role.id === id)?.name ?? "Unavailable role").join(", ") : "";
  const toggleTeamMember = (id: string, checked: boolean) => {
    setForm(current => {
      const teamMemberIds = auditTeamWithoutLead(
        checked ? [...new Set([...current.teamMemberIds, id])] : current.teamMemberIds.filter(item => item !== id),
        current.leadAuditorId,
      );
      const auditeeUserIds = current.auditeeUserIds === undefined || ro("auditeeId")
        ? current.auditeeUserIds : withoutAuditTeam(current.auditeeUserIds, current.leadAuditorId, teamMemberIds, value => value);
      return {
        ...current,
        teamMemberIds,
        auditeeUserIds,
        ...(!initial && auditeeUserIds !== current.auditeeUserIds ? {
          activities: pruneActivityAuditees(current.activities ?? [], auditeeUserIds ?? []),
        } : {}),
      };
    });
    clearError("teamMemberIds", "auditeeUserIds");
  };
  const toggleAuditee = (id: string, checked: boolean) => {
    const nextAuditeeIds = checked
      ? [...new Set([...selectedAuditeeIds, id])]
      : selectedAuditeeIds.filter(item => item !== id);
    setForm(current => ({
      ...current,
      auditeeUserIds: nextAuditeeIds,
      ...(!initial ? {
        activities: pruneActivityAuditees(current.activities ?? [], nextAuditeeIds),
      } : {}),
    }));
    clearError("auditeeUserIds", "activities", ...activityRows.map(row => `activity-${row.id}-auditeeId`));
  };
  const activityRows: AuditPlanActivity[] = form.activities !== undefined ? form.activities : [{
    id: `legacy-${form.id}`, section: form.activitySection, remarks: form.activityRemarks, auditeeId: form.activityAuditeeId,
  }];
  const activityAuditeeOptions = initial
    ? users.map(user => ({ id: user.id, name: auditUserLabel(user.fullName, user.email) }))
    : selectedAuditeeIds.flatMap(id => {
      const user = auditeeOptions.find(option => option.id === id);
      return user ? [{ id, name: auditUserLabel(user.fullName, user.email) }] : [];
    });
  const activityAuditeeOptionIds = new Set(activityAuditeeOptions.map(option => option.id));
  const activityAuditeeHistoricalOptions = [...new Set(activityRows.flatMap(activityAuditeeIds))]
    .filter(id => !activityAuditeeOptionIds.has(id))
    .map(id => ({ id, name: participantName(id) }));
  const dateBounds = {
    calendarStartDate: planDateRange?.from,
    dateRangeHint: planDateRange
      ? `Allowed date range: From ${formatDate(planDateRange.from)} 00:00 to ${formatDate(planDateRange.to)} 23:59 (inclusive).`
      : selectedSchedule ? "The linked Audit needs valid From and To dates before Plan dates can be entered." : "Select an individual Audit to see the allowed date range.",
    min: plannedDate(selectedSchedule?.plannedStartDate) ? `${selectedSchedule!.plannedStartDate.slice(0, 10)}T00:00` : undefined,
    max: plannedDate(selectedSchedule?.plannedEndDate) ? `${selectedSchedule!.plannedEndDate.slice(0, 10)}T23:59:59` : undefined,
  };
  const activityStructureLocked = ["activitySection", "activityRemarks", "activityAuditeeId", "activityPlannedStartDateTime", "activityPlannedEndDateTime"].some(ro);
  const setActivity = (id: string, key: keyof Omit<AuditPlanActivity, "id">, value: string) => {
    set("activities", activityRows.map(row => row.id === id ? { ...row, [key]: value,
      ...(key === "plannedStartDateTime" || key === "plannedEndDateTime" ? { legacyDateTimeDerived: false } : {}) } : row));
    clearError(`activity-${id}-${key}`, "activities");
  };
  const selectActivity = (id: string, section: string) => {
    if (!selectedSchedule || linkedSchedule.isFetching) {
      toast({ title: "Select a schedule and wait for it to load before choosing an activity." });
      return;
    }
    const selected = activityMaster.options.find(activity => activity.value === section);
    const remarks = typeof selected?.metadata?.activityDefaultRemarks === "string"
      ? selected.metadata.activityDefaultRemarks : "";
    set("activities", selectPlanActivity(activityRows, id, section, remarks, ro("activityRemarks")));
    clearError(`activity-${id}-section`, `activity-${id}-remarks`, "activities");
  };
  const availableActivityOptions = activitiesForAuditTypes(activityMaster.options, form.auditTypes);
  const addActivity = () => set("activities", [...activityRows, newPlanActivity()]);
  const deleteActivity = (id: string) => set("activities", activityRows.filter(row => row.id !== id));
  const setActivityAuditees = (id: string, auditeeIds: string[]) => {
    set("activities", activityRows.map(row => row.id === id ? withActivityAuditees(row, auditeeIds) : row));
    clearError(`activity-${id}-auditeeId`, "activities");
  };
  useEffect(() => {
    if (initial || !form.scheduleId || activityMaster.isLoading || activityMaster.error) return;
    const key = JSON.stringify([form.scheduleId, [...form.auditTypes].sort()]);
    if (defaultedActivitySchedule.current === key) return;
    setForm(current => {
      if (current.scheduleId !== form.scheduleId) return current;
      return {
        ...current,
        activities: defaultPlanActivities(activityMaster.options, current.auditTypes ?? []),
      };
    });
    defaultedActivitySchedule.current = key;
  }, [initial, form.scheduleId, form.auditTypes, activityMaster.options, activityMaster.isLoading, activityMaster.error]);
  const save = () => {
    const required: Array<[keyof AuditPlan, unknown]> = [
      ["scheduleId", form.scheduleId], ["auditTitle", form.auditTitle], ["leadAuditorId", form.leadAuditorId],
      ["teamMemberIds", form.teamMemberIds], ["auditeeUserIds", legacyAuditee ? true : selectedAuditeeIds], ["qaqcScope", form.qaqcScope],
      ["auditTypes", form.auditTypes], ["auditObjective", form.auditObjective], ["auditLanguage", form.auditLanguage], ["qaqcReference", form.qaqcReference],
      ["startDateTime", form.startDateTime], ["endDateTime", form.endDateTime],
      ["openingMeetingDateTime", form.openingMeetingDateTime], ["closingMeetingDateTime", form.closingMeetingDateTime],
    ];
    const nextErrors = Object.fromEntries(required.filter(([, value]) => Array.isArray(value) ? !value.length : !String(value ?? "").trim()).map(([key]) => [key, "This field is required."]));
    if (!navigator.onLine || eligibilityUnavailable) nextErrors.teamMemberIds = "Eligible users are unavailable. Connect and load this audit's eligible users before saving.";
    else if (form.teamMemberIds.some(id => !teamUsers.some(user => user.id === id))) nextErrors.teamMemberIds = "Remove or replace team members who are not eligible for this audit.";
    if (!legacyAuditee && (eligibilityUnavailable || !options.data?.auditeeUsers))
      nextErrors.auditeeUserIds = "Connect and load this audit’s eligible Auditees before saving.";
    else if (selectedAuditeeIds.some(id => !auditeeOptions.some(user => user.id === id)))
      nextErrors.auditeeUserIds = "Remove Auditees who are unavailable or are part of the Audit Team or Lead.";
    for (const row of activityRows) {
      if (activityAuditeeIds(row).some(id => !activityAuditeeOptionIds.has(id))) {
        nextErrors[`activity-${row.id}-auditeeId`] = initial
          ? "Remove or replace activity users who are not eligible for this audit."
          : "Choose activity Auditees from the users selected in field 5.";
      }
    }
    for (const key of ["auditMethods", "auditCriteria"] as const) {
      if (fc.fieldProps(key).required && !form[key]?.length) nextErrors[key] = "This field is required.";
    }
    Object.assign(nextErrors, auditPlanDateErrors(form as unknown as Record<string, unknown>, selectedSchedule ?? {}, activityRows));
    if (!initial) {
      if (!programmeId) nextErrors.programmeId = "Select an Audit Schedule first.";
      if (!approvedSchedules.some(schedule => schedule.id === form.scheduleId)) {
        nextErrors.scheduleId = "Select an available audit from the selected Audit Schedule.";
      }
      if (navigator.onLine && !programmeOptions.some(programme => programme.id === programmeId)) {
        nextErrors.programmeId = "Select an available Audit Schedule.";
      }
      if (navigator.onLine && (programmes.isFetching || programmeAudits.isFetching || programmes.error || programmeAudits.error)) {
        nextErrors.scheduleId = "Wait for the audit options to load successfully before saving.";
      }
    }
    if (form.leadAuditorId && !leadUsers.some(user => user.id === form.leadAuditorId)) nextErrors.leadAuditorId = "Select a lead from those chosen when this schedule was created.";
    if (!activityRows.length) nextErrors.activities = "Add at least one activity row.";
    activityRows.forEach(row => {
      if (!row.section.trim()) nextErrors[`activity-${row.id}-section`] = "Select an activity.";
      else if (!initial && !activityMaster.isLoading && !activityMaster.error && !availableActivityOptions.some(option => option.value === row.section)) {
        nextErrors[`activity-${row.id}-section`] = "Select an activity linked to the selected Audit Type.";
      }
      if (!row.remarks.trim()) nextErrors[`activity-${row.id}-remarks`] = "Enter activity remarks.";
      if (initial ? !hasAuditActivityAuditeeSelection(row) : !activityAuditeeIds(row).length) {
        nextErrors[`activity-${row.id}-auditeeId`] = initial
          ? "Select one or more Auditees for this activity."
          : "Select one or more Auditees from field 5 for this activity.";
      }
    });
    const duplicateActivitySections = new Set(duplicateAuditPlanActivitySections(activityRows.map(row => row.section)));
    activityRows.forEach(row => {
      const section = row.section.trim().toLocaleLowerCase();
      if (section && duplicateActivitySections.has(section)) {
        nextErrors[`activity-${row.id}-section`] = "This activity is already selected in another row.";
      }
    });
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }
    setErrors({});
    const firstActivity = activityRows[0];
    const payload = {
      ...form, auditeeId: activityRows[0]?.auditeeId ?? form.auditeeId, activities: activityRows,
      activitySection: firstActivity?.section ?? "", activityRemarks: firstActivity?.remarks ?? "",
      activityAuditeeId: firstActivity?.auditeeId ?? "",
      activityDateTime: firstActivity?.plannedStartDateTime ?? "",
    };
    const success = (title: string, updated?: AuditPlan) => {
      qc.invalidateQueries({ queryKey: ["/api/audit/plans"] });
      if (updated) qc.setQueryData(getGetAuditPlanQueryKey(form.id), updated);
      else qc.invalidateQueries({ queryKey: getGetAuditPlanQueryKey(form.id) });
      qc.invalidateQueries({ queryKey: ["/api/audit/schedules"] });
      toast({ title });
      onClose();
    };
    if (initial && !queued) {
      update.mutate({ id: form.id, data: payload }, { onSuccess: updated => success("Audit plan updated", updated), onError: e => toast({ title: "Unable to save", description: errorText(e), variant: "destructive" }) });
      return;
    }
    const saveOffline = async () => {
      try {
        await queueAuditPlan(payload, queued ? queuedOperation : "create");
        window.dispatchEvent(new Event("audit-plan-outbox-changed"));
        success(navigator.onLine ? "Audit Plan saved on this device. Retrying synchronization." : "Audit plan saved offline. It will sync automatically when the network returns.");
        if (navigator.onLine) void syncQueuedAuditPlans().then(result => {
          if (result.synced) {
            qc.invalidateQueries({ queryKey: ["/api/audit/plans"] });
            qc.invalidateQueries({ queryKey: ["/api/audit/schedules"] });
          }
          if (result.failed) toast({ title: "Audit Plan needs correction", description: result.errors?.[0] ?? "Synchronization failed. Your plan remains on this device.", variant: "destructive" });
        }).catch(error => toast({ title: "Unable to synchronize", description: errorText(error), variant: "destructive" }));
      } catch (error) {
        toast({ title: "Unable to save offline", description: errorText(error), variant: "destructive" });
      }
    };
    if (!navigator.onLine || queued) {
      void saveOffline();
      return;
    }
    create.mutate({ data: payload }, {
      onSuccess: () => success("Audit plan created"),
      onError: e => {
        if (e instanceof TypeError || !navigator.onLine) void saveOffline();
        else toast({ title: "Unable to save", description: errorText(e), variant: "destructive" });
      },
    });
  };
  const ErrorText = ({ name }: { name: string }) => errors[name] ? <p className="mt-1 text-sm text-destructive">{errors[name]}</p> : null;
  const invalid = (name: string) => ({
    "aria-invalid": errors[name] ? true as const : undefined,
    ...(["startDateTime", "endDateTime", "openingMeetingDateTime", "closingMeetingDateTime"].includes(name)
      || /^activity-.*-planned(?:Start|End)DateTime$/.test(name) ? plannedBlur(name) : {}),
  });
  const plannedBlur = (key: string) => ({
    onBlur: () => {
      const dateErrors = auditPlanDateErrors(form as unknown as Record<string, unknown>, selectedSchedule ?? {}, activityRows);
      setErrors(current => {
        const next = { ...current };
        if (dateErrors[key]) next[key] = dateErrors[key];
        else delete next[key];
        return next;
      });
    },
  });
  const disabled = (key: string) => readOnly || ro(key);
  const isIsoDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  const liveFeasibilityErrors = scheduleDateErrors(
    { plannedStartDate: feasibilityFromDate, plannedEndDate: feasibilityToDate },
    feasibilityRange,
  );
  const feasibilityToMin = isIsoDate(feasibilityFromDate)
    && (!feasibilityRange?.fromDate || feasibilityFromDate >= feasibilityRange.fromDate)
    && (!feasibilityRange?.toDate || feasibilityFromDate <= feasibilityRange.toDate)
    ? feasibilityFromDate
    : feasibilityRange?.fromDate;
  const submitFeasibility = (decision: "cancelled" | "reschedule") => {
    const feedback = feasibilityFeedback.trim();
    if (!feedback) {
      setFeasibilityError("Remarks / Feedback is required.");
      return;
    }
    if (decision === "reschedule") {
      if (!feasibilityFromDate.trim() || !feasibilityToDate.trim()) {
        setFeasibilityDateError("From Date and To Date are required to reschedule.");
        return;
      }
      if (!isIsoDate(feasibilityFromDate) || !isIsoDate(feasibilityToDate)) {
        setFeasibilityDateError("Enter valid From Date and To Date values.");
        return;
      }
      const rangeErrors = scheduleDateErrors(
        { plannedStartDate: feasibilityFromDate, plannedEndDate: feasibilityToDate },
        feasibilityRange,
      );
      const firstRangeError = rangeErrors.plannedStartDate ?? rangeErrors.plannedEndDate;
      if (firstRangeError) {
        setFeasibilityDateError(firstRangeError);
        return;
      }
    }
    recordFeasibility.mutate({ id: form.scheduleId, data: {
      decision, feedback,
      ...(decision === "reschedule" ? { fromDate: feasibilityFromDate, toDate: feasibilityToDate } : {}),
    } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["/api/audit/schedules"] });
        qc.invalidateQueries({ queryKey: ["/api/audit/plans"] });
        if (form.scheduleId) void linkedSchedule.refetch();
        toast({ title: decision === "cancelled" ? "Audit cancelled" : "Audit dates rescheduled" });
        setFeasibilityOpen(false);
        if (decision === "cancelled" || !initial) {
          onClose();
        } else {
          setForm(current => ({ ...current, auditFeasible: true }));
        }
      },
      onError: error => toast({ title: "Unable to update audit feasibility", description: errorText(error), variant: "destructive" }),
    });
  };
  return <div className="grid gap-4 py-2">
    {!navigator.onLine && <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">You are offline. This plan will be saved on this device and synchronized automatically when the network returns.</div>}
    <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
      {initial && <div>
        <Label htmlFor="plan-programme">Audit Schedule *</Label>
        <Input id="plan-programme" className="mt-2" readOnly
          value={linkedProgramme.data && linkedProgramme.data.id === linkedProgrammeId ? linkedProgramme.data.title : ""}
          placeholder={linkedSchedule.isError || linkedProgramme.isError
            ? "Unable to load linked Audit Schedule"
            : linkedSchedule.isFetching || linkedProgramme.isFetching
              ? "Loading Audit Schedule…"
              : !navigator.onLine ? "Audit Schedule unavailable offline" : "No linked Audit Schedule"}
        />
        {(linkedSchedule.isError || linkedProgramme.isError) && <p className="mt-2 text-xs text-destructive">
          Unable to load the linked Audit Schedule.
          <Button type="button" size="sm" variant="link" onClick={() => {
            if (linkedSchedule.isError) void linkedSchedule.refetch();
            if (linkedProgramme.isError) void linkedProgramme.refetch();
          }}>Retry</Button>
        </p>}
      </div>}
      {!initial && <div>
        <Label htmlFor="plan-programme">Audit Schedule *</Label>
        {presetSchedule ? <Input
          id="plan-programme" className="mt-2" readOnly disabled={disabled("scheduleId")}
          value={(presetProgramme && presetProgramme.id === presetSchedule.parentId ? presetProgramme.title : undefined)
            ?? programmes.data?.find(programme => programme.id === presetSchedule.parentId)?.title ?? ""}
          placeholder="Loading Audit Schedule…" {...invalid("programmeId")}
        /> : <Select value={programmeId} disabled={disabled("scheduleId") || programmes.isFetching} onValueChange={selectProgramme}>
          <SelectTrigger id="plan-programme" className="mt-2" {...invalid("programmeId")}><SelectValue placeholder="Select a New Schedule"/></SelectTrigger>
          <SelectContent>{programmeOptions.map(programme => <SelectItem key={programme.id} value={programme.id}>{programme.title}</SelectItem>)}</SelectContent>
        </Select>}
        <ErrorText name="programmeId"/>
        {programmes.isFetching && <p className="mt-2 text-xs text-muted-foreground">Loading Audit Schedules…</p>}
        {programmes.error && <p className="mt-2 text-xs text-destructive">{errorText(programmes.error)} <Button type="button" size="sm" variant="link" onClick={() => programmes.refetch()}>Retry</Button></p>}
        {!programmes.isFetching && !programmes.error && !programmeOptions.length && <p className="mt-2 text-xs text-muted-foreground">No New Schedules are available for planning.</p>}
      </div>}
      <div>
        <div className="mb-4">
          <Label htmlFor="audit-plan-number">Audit Plan Number</Label>
          <Input id="audit-plan-number" className="mt-2 font-mono" readOnly
            value={initial?.planNumber || (navigator.onLine && !numberPreview.isError ? numberPreview.data?.planNumber ?? "" : "")}
            placeholder={initial && !queued ? "Not assigned (existing plan)" : !form.scheduleId ? "Select an Audit Title to generate the number" : !navigator.onLine ? "Generated when saved online" : numberPreview.isFetching ? "Generating…" : numberPreview.isError ? "Unable to generate—see details below" : "Automatically generated"} />
          {!initial?.planNumber && (!initial || (queued && queuedOperation === "create")) && <p className="mt-2 text-xs text-muted-foreground">Uses the saved Audit Plan number range. The displayed next number is confirmed on save and may change if another plan is saved first.</p>}
          {numberPreview.error && !initial?.planNumber && <p role="alert" className="mt-2 text-xs text-destructive">{errorText(numberPreview.error)} <Button type="button" size="sm" variant="link" onClick={() => void numberPreview.refetch()}>Retry</Button></p>}
        </div>
        <Label htmlFor="plan-source-audit">Audit Title *</Label>
        {presetSchedule ? <Input
          id="plan-source-audit" className="mt-2" readOnly disabled={disabled("scheduleId")}
          value={presetSchedule.title} {...invalid("scheduleId")}
        /> : <Select value={form.scheduleId} disabled={!!initial || disabled("scheduleId") || !programmeId || programmeAudits.isFetching || !!programmes.error || !!programmeAudits.error} onValueChange={selectSchedule}>
          <SelectTrigger id="plan-source-audit" className="mt-2" {...invalid("scheduleId")}><SelectValue placeholder={!initial && !programmeId ? "Select an Audit Schedule first" : "Select an audit title"}/></SelectTrigger>
          <SelectContent>{approvedSchedules.map(schedule => <SelectItem key={schedule.id} value={schedule.id}>{schedule.title}</SelectItem>)}</SelectContent>
        </Select>}
        <ErrorText name="scheduleId"/>
        {planDateRange && <p className="mt-2 text-xs text-muted-foreground">Allowed planned dates: {planDateRange.label}. Times on the final date are included.</p>}
        {!initial && programmeAudits.isFetching && <p className="mt-2 text-xs text-muted-foreground">Loading audits…</p>}
        {!initial && programmeAudits.error && <p className="mt-2 text-xs text-destructive">{errorText(programmeAudits.error)} <Button type="button" size="sm" variant="link" onClick={() => programmeAudits.refetch()}>Retry</Button></p>}
        {!initial && programmeId && !programmeAudits.isFetching && !programmeAudits.error && !approvedSchedules.length && <p className="mt-2 text-xs text-muted-foreground">No audits are available in this schedule. Audits with an existing plan or a cancellation are excluded.</p>}
      </div>
    </div>
    <div><Label>1. Audit Feasible *</Label><RadioGroup className="mt-2" value={form.auditFeasible ? "yes" : "no"} disabled={disabled("auditFeasible")} onValueChange={value => { const feasible = value === "yes"; set("auditFeasible", feasible); if (!feasible) setFeasibilityOpen(true); }}><SearchableSelectionList label="Search Audit feasibility choices" listClassName="flex gap-6" disabled={disabled("auditFeasible")}><div className="flex items-center gap-2"><RadioGroupItem value="yes" id="plan-feasible-yes"/><Label htmlFor="plan-feasible-yes">Yes</Label></div><div className="flex items-center gap-2"><RadioGroupItem value="no" id="plan-feasible-no"/><Label htmlFor="plan-feasible-no">No</Label></div></SearchableSelectionList></RadioGroup></div>
    <Dialog open={feasibilityOpen} onOpenChange={open => { setFeasibilityOpen(open); if (!open) setForm(current => ({ ...current, auditFeasible: true })); }}><DialogContent><DialogHeader><DialogTitle>Audit is not feasible</DialogTitle><DialogDescription>Enter the required feedback. New dates are required only to reschedule the audit; canceling does not require dates.</DialogDescription></DialogHeader><div><Label htmlFor="feasibility-feedback">Remarks / Feedback *</Label><Textarea id="feasibility-feedback" className="mt-2" rows={5} value={feasibilityFeedback} aria-invalid={!!feasibilityError} onChange={event => { setFeasibilityFeedback(event.target.value); setFeasibilityError(""); }} placeholder="Enter remarks or feedback"/>{feasibilityError && <p className="mt-1 text-sm text-destructive">{feasibilityError}</p>}</div>{feasibilityRange && <p className="text-xs text-muted-foreground">Allowed schedule dates: {formatDate(feasibilityRange.fromDate)} to {formatDate(feasibilityRange.toDate)} (inclusive).</p>}<div className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor="feasibility-from-date">From Date</Label><Input id="feasibility-from-date" type="date" className="mt-2" min={feasibilityRange?.fromDate} max={feasibilityRange?.toDate} calendarStartDate={feasibilityRange?.fromDate} value={feasibilityFromDate} aria-invalid={!!(liveFeasibilityErrors.plannedStartDate || feasibilityDateError)} onChange={event => { setFeasibilityFromDate(event.target.value); setFeasibilityDateError(""); }}/>{liveFeasibilityErrors.plannedStartDate && <p role="alert" className="mt-1 text-xs text-destructive">{liveFeasibilityErrors.plannedStartDate}</p>}</div><div><Label htmlFor="feasibility-to-date">To Date</Label><Input id="feasibility-to-date" type="date" className="mt-2" min={feasibilityToMin} max={feasibilityRange?.toDate} calendarStartDate={isIsoDate(feasibilityFromDate) ? feasibilityFromDate : feasibilityRange?.fromDate} value={feasibilityToDate} aria-invalid={!!(liveFeasibilityErrors.plannedEndDate || feasibilityDateError)} onChange={event => { setFeasibilityToDate(event.target.value); setFeasibilityDateError(""); }}/>{liveFeasibilityErrors.plannedEndDate && <p role="alert" className="mt-1 text-xs text-destructive">{liveFeasibilityErrors.plannedEndDate}</p>}</div>{feasibilityDateError && feasibilityDateError !== liveFeasibilityErrors.plannedStartDate && feasibilityDateError !== liveFeasibilityErrors.plannedEndDate && <p role="alert" className="text-sm text-destructive sm:col-span-2">{feasibilityDateError}</p>}</div><DialogFooter><Button variant="destructive" disabled={recordFeasibility.isPending} onClick={() => submitFeasibility("cancelled")}>Cancel Audit</Button><Button disabled={recordFeasibility.isPending} onClick={() => submitFeasibility("reschedule")}>Reschedule Audit</Button></DialogFooter></DialogContent></Dialog>
    <fieldset disabled={!form.auditFeasible} className={`grid gap-4 ${!form.auditFeasible ? "opacity-50" : ""}`}>
    <div><Label>2. Audit Title *</Label><Input className="mt-2" readOnly disabled={readOnly} value={form.auditTitle} {...invalid("auditTitle")} placeholder="Generated from Audit Schedule"/><ErrorText name="auditTitle"/></div>
    <div><Label>3. Lead / Internal Auditor *</Label><Select value={form.leadAuditorId} disabled={disabled("leadAuditorId") || eligibilityUnavailable} onValueChange={value => set("leadAuditorId", value)}><SelectTrigger className="mt-2" {...invalid("leadAuditorId")}><SelectValue placeholder="Select lead auditor"/></SelectTrigger><SelectContent>{leadUsers.map(user => <SelectItem key={user.id} value={user.id}>{auditUserLabel(user.fullName, user.email)}{user.designation ? ` — ${user.designation}` : ""}</SelectItem>)}{form.leadAuditorId && !leadUsers.some(user => user.id === form.leadAuditorId) && <SelectItem value={form.leadAuditorId} disabled>{participantName(form.leadAuditorId)} — unavailable, replace</SelectItem>}</SelectContent></Select><ErrorText name="leadAuditorId"/>{form.scheduleId && selectedSchedule?.teamLeadIds != null && !leadUsers.length && <p className="mt-1 text-xs text-muted-foreground">No selected Audit Team Leads currently have eligible Audit access for this audit.</p>}</div>
    <div><Label>4. Audit Team *</Label><DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="outline" className="mt-2 w-full justify-between font-normal" disabled={disabled("teamMemberIds")} {...invalid("teamMemberIds")}><span className="truncate">{selectedTeamNames.length ? selectedTeamNames.join(", ") : "Select Audit Team"}</span><ChevronDown className="ml-2 size-4 shrink-0"/></Button></DropdownMenuTrigger><DropdownMenuContent className="w-[var(--radix-dropdown-menu-trigger-width)]">{teamUsers.map(user => <DropdownMenuCheckboxItem key={user.id} disabled={eligibilityUnavailable} checked={form.teamMemberIds.includes(user.id)} onSelect={event => event.preventDefault()} onCheckedChange={checked => toggleTeamMember(user.id, checked === true)}>{auditUserLabel(user.fullName, user.email)}{user.designation ? ` — ${user.designation}` : ""}</DropdownMenuCheckboxItem>)}{form.teamMemberIds.filter(id => !teamUsers.some(user => user.id === id)).map(id => <DropdownMenuCheckboxItem key={id} checked onSelect={event => event.preventDefault()} onCheckedChange={() => toggleTeamMember(id, false)}>{participantName(id)} — unavailable, remove</DropdownMenuCheckboxItem>)}</DropdownMenuContent></DropdownMenu><ErrorText name="teamMemberIds"/><p className="mt-1 text-xs text-muted-foreground">The selected Lead / Internal Auditor is excluded from the Audit Team.</p>
      {eligibilityUnavailable && <p role="alert" className="mt-1 text-sm text-destructive">{!form.scheduleId ? "Select an individual audit to load eligible users." : "Eligible users are unavailable. Connect and retry before saving."} {navigator.onLine && form.scheduleId && <Button type="button" variant="link" onClick={() => void options.refetch()}>Retry</Button>}</p>}
      {!eligibilityUnavailable && form.teamMemberIds.some(id => !users.some(user => user.id === id)) && <p role="alert" className="mt-1 text-sm text-destructive">Some retained team selections are not eligible for this audit. Remove or replace them before saving.</p>}
    </div>
    <div><Label htmlFor="plan-auditee">5. Auditee *</Label>
      <DropdownMenu><DropdownMenuTrigger asChild>
        <Button id="plan-auditee" type="button" variant="outline" className="mt-2 w-full justify-between font-normal"
          disabled={disabled("auditeeId") || (!selectedAuditeeIds.length && eligibilityUnavailable)} {...invalid("auditeeUserIds")}>
          <span className="truncate">{selectedAuditeeIds.length ? selectedAuditeeIds.map(participantName).join(", ")
            : legacyAuditee ? legacyAuditeeNames : !form.scheduleId ? "Select an individual audit first" : options.isFetching ? "Loading eligible users…" : "Select Auditee"}</span>
          <ChevronDown className="ml-2 size-4 shrink-0"/>
        </Button>
      </DropdownMenuTrigger><DropdownMenuContent className="max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto">
        {!auditeeOptions.length && <DropdownMenuLabel>{eligibilityUnavailable ? "Eligible users are unavailable" : "No eligible Auditees"}</DropdownMenuLabel>}
        {auditeeOptions.map(user => <DropdownMenuCheckboxItem key={user.id} disabled={eligibilityUnavailable} checked={selectedAuditeeIds.includes(user.id)}
          onSelect={event => event.preventDefault()} onCheckedChange={checked => toggleAuditee(user.id, checked === true)}>
          {auditUserLabel(user.fullName, user.email)}{user.designation ? ` — ${user.designation}` : ""}
        </DropdownMenuCheckboxItem>)}
        {selectedAuditeeIds.filter(id => !auditeeOptions.some(user => user.id === id)).map(id => <DropdownMenuCheckboxItem key={id} checked
          onSelect={event => event.preventDefault()} onCheckedChange={() => toggleAuditee(id, false)}>{participantName(id)} — unavailable, remove</DropdownMenuCheckboxItem>)}
      </DropdownMenuContent></DropdownMenu>
      <ErrorText name="auditeeUserIds"/>
      {!readOnly && <p className="mt-1 text-xs text-muted-foreground">Only eligible users for the linked project or department are listed. The Lead / Internal Auditor and Audit Team are excluded.{legacyAuditee && " This plan has historical Auditee Roles. Select users here to replace them."}</p>}
    </div>
    <div><Label>6. QA/QC Scope *</Label><Textarea className="mt-2" disabled={disabled("qaqcScope")} value={form.qaqcScope} onChange={event => set("qaqcScope", event.target.value)} {...invalid("qaqcScope")} placeholder="Prefilled from Audit Schedule; edit for this Audit Plan"/><ErrorText name="qaqcScope"/></div>
    <div><Label>7. Audit Type *</Label><Input className="mt-2" readOnly disabled={readOnly} value={form.auditTypes.join(", ")} {...invalid("auditTypes")} placeholder="Prefilled from Audit Schedule"/><ErrorText name="auditTypes"/></div>
    <PlanSelection id="auditMethods" number={8} label="Audit Method" options={Object.values(AuditPlanAuditMethodsItem)}
      value={form.auditMethods ?? []} onChange={value => set("auditMethods", value)}
      disabled={disabled("auditMethods")} required={fc.fieldProps("auditMethods").required} error={errors.auditMethods}/>
    <PlanSelection id="auditCriteria" number={9} label="Audit Criteria" options={Object.values(AuditPlanAuditCriteriaItem)}
      value={form.auditCriteria ?? []} onChange={value => set("auditCriteria", value)}
      disabled={disabled("auditCriteria")} required={fc.fieldProps("auditCriteria").required} error={errors.auditCriteria}/>
    <div><Label htmlFor="plan-objective">10. Objective *</Label><Textarea id="plan-objective" className="mt-2" rows={4} maxLength={4000} disabled={disabled("auditObjective")} value={form.auditObjective ?? ""} onChange={event => set("auditObjective", event.target.value)} {...invalid("auditObjective")} placeholder="Enter the audit objective"/><ErrorText name="auditObjective"/></div>
    <div><Label>11. Audit Language *</Label><Textarea className="mt-2" readOnly disabled={readOnly} value={form.auditLanguage} {...invalid("auditLanguage")}/><ErrorText name="auditLanguage"/></div>
    <div><Label>12. QA/QC References *</Label><Select value={form.qaqcReference} disabled={readOnly || !form.scheduleId || ro("qaqcReference")} onValueChange={value => set("qaqcReference", value)}><SelectTrigger className="mt-2" {...invalid("qaqcReference")}><SelectValue placeholder="Select QA/QC reference"/></SelectTrigger><SelectContent>{form.qaqcReference && <SelectItem value={form.qaqcReference}>{form.qaqcReference}</SelectItem>}</SelectContent></Select><ErrorText name="qaqcReference"/></div>
    <div><Label>13. Description of Audit</Label><Textarea className="mt-2" value={form.description ?? ""} disabled={disabled("description")} onChange={event => set("description", event.target.value)} placeholder="Optional"/></div>
    <PlanDateTimeField number={14} label="Start Date & Time" remark={form.startDateTimeRemark} onRemarkChange={value => set("startDateTimeRemark", value)} remarkReadOnly={readOnly || ro("startDateTimeRemark")} error={errors.startDateTime} inputProps={{ ...dateBounds, value: form.startDateTime.slice(0,16), disabled: disabled("startDateTime"), ...invalid("startDateTime"), onChange: event => set("startDateTime", event.target.value) }}/>
    <PlanDateTimeField number={15} label="End Date & Time" remark={form.endDateTimeRemark} onRemarkChange={value => set("endDateTimeRemark", value)} remarkReadOnly={readOnly || ro("endDateTimeRemark")} error={errors.endDateTime} inputProps={{ ...dateBounds, value: form.endDateTime.slice(0,16), disabled: disabled("endDateTime"), ...invalid("endDateTime"), onChange: event => set("endDateTime", event.target.value) }}/>
    <PlanDateTimeField number={16} label="Opening Meeting" remark={form.openingMeetingDateTimeRemark} onRemarkChange={value => set("openingMeetingDateTimeRemark", value)} remarkReadOnly={readOnly || ro("openingMeetingDateTimeRemark")} error={errors.openingMeetingDateTime} inputProps={{ ...dateBounds, value: form.openingMeetingDateTime.slice(0,16), disabled: disabled("openingMeetingDateTime"), ...invalid("openingMeetingDateTime"), onChange: event => set("openingMeetingDateTime", event.target.value) }}/>
    <PlanDateTimeField number={17} label="Closing Meeting" remark={form.closingMeetingDateTimeRemark} onRemarkChange={value => set("closingMeetingDateTimeRemark", value)} remarkReadOnly={readOnly || ro("closingMeetingDateTimeRemark")} error={errors.closingMeetingDateTime} inputProps={{ ...dateBounds, value: form.closingMeetingDateTime.slice(0,16), disabled: disabled("closingMeetingDateTime"), ...invalid("closingMeetingDateTime"), onChange: event => set("closingMeetingDateTime", event.target.value) }}/>
     <div className="min-w-0 max-w-full space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><Label>18. Activity Details *</Label><p className="mt-1 text-xs text-muted-foreground">Activities linked to the selected Audit Type are added automatically. Add OTHERS manually; it can appear more than once. Add each other activity once. Planned dates must fall within the linked Audit.</p></div>{!readOnly && <Button type="button" variant="outline" size="sm" onClick={addActivity} disabled={activityStructureLocked}><Plus className="mr-2 size-4"/>Add row</Button>}</div>
       <p className="text-sm text-muted-foreground">Choose activity Auditees from the users selected in field 5. You can assign different people to each activity.</p>
       {activityMaster.isLoading && <p className="text-sm text-muted-foreground">Loading Activities master…</p>}
       {activityMaster.error && <p role="alert" className="text-sm text-destructive">Unable to load Activities master. <Button type="button" variant="link" onClick={() => void activityMaster.refetch()}>Retry</Button></p>}
       <div className="overflow-x-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead className="min-w-56">Activities / Section</TableHead><TableHead className="min-w-72">Remarks</TableHead><TableHead className="min-w-56">Auditees for the Activity</TableHead><TableHead className="min-w-56">Planned Start *</TableHead><TableHead className="min-w-56">Planned End *</TableHead>{!readOnly && <TableHead className="w-16 text-right">Action</TableHead>}</TableRow></TableHeader><TableBody>
         {activityRows.map(row => <TableRow key={row.id}><TableCell className="align-top"><Select value={row.section} disabled={disabled("activitySection") || activityMaster.isLoading} onValueChange={value => selectActivity(row.id, value)}><SelectTrigger {...invalid(`activity-${row.id}-section`)}><SelectValue placeholder={activityMaster.isLoading ? "Loading activities…" : !form.auditTypes.length ? "Select an audit first" : !availableActivityOptions.length ? "No activities for this Audit Type" : "Select activity"}/></SelectTrigger><SelectContent>{availableActivityOptions.map(activity => <SelectItem key={activity.value} value={activity.value} disabled={!isRepeatableAuditPlanActivity(activity.value) && activity.value !== row.section && activityRows.some(candidate => candidate.id !== row.id && candidate.section.trim().toLocaleLowerCase() === activity.value.trim().toLocaleLowerCase())}>{activity.label}</SelectItem>)}{row.section && !availableActivityOptions.some(activity => activity.value === row.section) && <SelectItem key={row.section} value={row.section} disabled>{activityMaster.options.find(activity => activity.value === row.section)?.label ?? row.section}</SelectItem>}</SelectContent></Select><ErrorText name={`activity-${row.id}-section`}/></TableCell>
          <TableCell className="align-top"><Textarea rows={3} value={row.remarks} disabled={disabled("activityRemarks")} {...invalid(`activity-${row.id}-remarks`)} onChange={event => setActivity(row.id, "remarks", event.target.value)} placeholder="Enter remarks"/><ErrorText name={`activity-${row.id}-remarks`}/></TableCell>
           <TableCell className="align-top">
             <ActivityMultiSelect label={`Select Auditees for ${row.section || "activity"}`} options={activityAuditeeOptions}
               historicalOptions={activityAuditeeHistoricalOptions} value={activityAuditeeIds(row)}
               disabled={disabled("activityAuditeeId") || (!initial && !selectedAuditeeIds.length)}
               onChange={ids => setActivityAuditees(row.id, ids)}/>
             <ErrorText name={`activity-${row.id}-auditeeId`}/>
           </TableCell>
          <TableCell className="align-top"><Input aria-label={`Planned Start for ${row.section || "activity"}`} type="datetime-local" {...dateBounds} value={(row.plannedStartDateTime ?? "").slice(0,16)} disabled={disabled("activityPlannedStartDateTime")} {...invalid(`activity-${row.id}-plannedStartDateTime`)} onChange={event => setActivity(row.id, "plannedStartDateTime", event.target.value)}/><ErrorText name={`activity-${row.id}-plannedStartDateTime`}/>{row.legacyDateTimeDerived && <p className="mt-1 text-xs text-muted-foreground">Derived from saved legacy date/time. Confirm or correct before saving.</p>}</TableCell>
          <TableCell className="align-top"><Input aria-label={`Planned End for ${row.section || "activity"}`} type="datetime-local" {...dateBounds} value={(row.plannedEndDateTime ?? "").slice(0,16)} disabled={disabled("activityPlannedEndDateTime")} {...invalid(`activity-${row.id}-plannedEndDateTime`)} onChange={event => setActivity(row.id, "plannedEndDateTime", event.target.value)}/><ErrorText name={`activity-${row.id}-plannedEndDateTime`}/></TableCell>
          {!readOnly && <TableCell className="align-top text-right"><Button type="button" size="icon" variant="ghost" aria-label="Delete activity row" onClick={() => deleteActivity(row.id)} disabled={activityStructureLocked}><Trash2 className="size-4"/></Button></TableCell>}</TableRow>)}
         {!activityRows.length && <TableRow><TableCell colSpan={5 + (readOnly ? 0 : 1)} className="py-8 text-center text-sm text-muted-foreground">No activity rows. Add the first activity.</TableCell></TableRow>}
      </TableBody></Table></div><ErrorText name="activities"/></div>
    </fieldset>
    <DialogFooter><Button variant="outline" onClick={onClose}>{readOnly ? "Back to plans" : "Cancel"}</Button>{!readOnly && <Button onClick={save} disabled={!form.auditFeasible || create.isPending || update.isPending}>{initial ? "Save changes" : "Create Plan"}</Button>}</DialogFooter>
  </div>;
}

function SendForAuditDialog({ plan, open, onOpenChange, onSent }: {
  plan?: AuditPlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: () => void;
}) {
  const sendForAudit = useSendAuditPlanForExecution();
  const { toast } = useToast();
  const submit = () => {
    if (!plan) return;
    sendForAudit.mutate({ id: plan.id, data: {} }, {
      onSuccess: () => {
        onOpenChange(false);
        onSent();
      },
      onError: error => toast({ title: "Unable to send for audit", description: errorText(error), variant: "destructive" }),
    });
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{workflowConfirmationMessage("send", "this audit plan").title}</DialogTitle>
        <DialogDescription>This will hand the plan over to Audit Execution and send notifications according to configured email rules. Choose Cancel to leave the workflow unchanged.</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sendForAudit.isPending}>Cancel</Button>
        <Button onClick={submit} disabled={!plan || sendForAudit.isPending}>{sendForAudit.isPending ? "Submitting…" : "Yes, send"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Plans() {
  const permissions = useAuditCapabilities();
  const [resendPlan, setResendPlan] = useState<AuditPlan>();
  const [queuedPlans, setQueuedPlans] = useState<QueuedAuditPlan[]>([]);
  const [correcting, setCorrecting] = useState<QueuedAuditPlan>();
  useEffect(() => {
    const load = () => { void listQueuedAuditPlans().then(setQueuedPlans).catch(() => undefined); };
    load();
    window.addEventListener("audit-plan-outbox-changed", load);
    return () => window.removeEventListener("audit-plan-outbox-changed", load);
  }, []);
  const [page, setPage] = useState(1); const [open, setOpen] = useState(false); const [search, setSearch] = useState(""); const [sendPlan, setSendPlan] = useState<AuditPlan>();
  const [planFilters, setPlanFilters] = useState<PlanFilters>(EMPTY_PLAN_FILTERS);
  const [, navigate] = useLocation();
  const register = usePlanRegister();
  const openAudit = useSendAuditPlanForExecution(); const remove = useDeleteAuditPlan(); const qc = useQueryClient(); const { toast } = useToast();
  const allPlans = register.plans.data;
  const scheduleItems = register.schedules.data;
  const rows = useMemo(() => (allPlans ?? []).map(plan => buildPlanRow(plan, { byId: register.scheduleMap, failed: !!register.schedules.error, loading: register.schedules.isLoading }, register.lookups)),
    [allPlans, register.scheduleMap, register.schedules.error, register.schedules.isLoading, register.lookups]);
  const filtered = useMemo(() => filterPlanRows(rows, planFilters, search), [rows, planFilters, search]);
  const paged = paginate(filtered, page, PAGE_SIZE);
  const availableSchedules = useMemo(() => availablePlanSchedules(scheduleItems ?? [], allPlans ?? []), [scheduleItems, allPlans]);
  const changeFilters = (next: PlanFilters) => { setPlanFilters(next); setPage(1); };
  const refresh = (title: string) => {
    qc.invalidateQueries({ queryKey: ["/api/audit/plans"] });
    qc.invalidateQueries({ queryKey: ["/api/audit/schedules"] });
    qc.invalidateQueries({ queryKey: ["/api/audit/audits"] });
    toast({ title });
  };
  const loadError = register.user.error ?? register.plans.error;
  const loading = register.user.isLoading || register.plans.isLoading;
  return <div className="space-y-5"><PageHeader title="Audit plans" description="Define the Stage 2 Audit Planning programme" action={<Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button data-testid="button-new-plan" disabled={!permissions.can("plans", "create_edit")}><Plus className="mr-2 size-4"/>New plan</Button></DialogTrigger><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>Create Audit Plan</DialogTitle></DialogHeader><PlanForm schedules={availableSchedules} onClose={() => setOpen(false)}/></DialogContent></Dialog>}/>
    <Input className="max-w-sm" data-testid="input-search-plans" aria-label="Search audit title" placeholder="Search audit title..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}/>
    <PlanRegisterFilters rows={rows} filters={planFilters} onChange={changeFilters} typeLabels={register.typeLabels} lookupErrors={register.lookupErrors}/>
    {loadError ? <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"><span>Unable to load audit plans. {errorText(loadError)}</span><Button size="sm" variant="outline" data-testid="button-retry-plans" onClick={() => void register.plans.refetch()}>Retry</Button></div>
      : loading ? <div className="space-y-2" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-11 animate-pulse rounded bg-muted"/>)}</div>
      : !filtered.length ? <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="text-plans-empty">{rows.length ? <>No audit plans match the current search and filters. <Button variant="link" size="sm" onClick={() => { changeFilters(EMPTY_PLAN_FILTERS); setSearch(""); }}>Clear filters</Button></> : "No audit plans yet."}</div>
      : <PlanRegisterTable rows={paged.rows} typeLabels={register.typeLabels}
          renderTitle={({ plan }) => <Link className="font-medium underline-offset-4 hover:underline" data-testid={`link-plan-${plan.id}`} href={`/audit/plans/${plan.id}`}>{plan.auditTitle}</Link>}
          renderActions={({ plan, approvalStatus }) => <>
            <AuditPlanDownload id={plan.id}/>
            <Button size="sm" variant="outline" asChild><Link href={`/audit/plans/${plan.id}`}>{plan.status === "Draft" && permissions.can("plans", "create_edit") ? <Pencil className="mr-2 size-4"/> : <Eye className="mr-2 size-4"/>}{plan.status === "Draft" && permissions.can("plans", "create_edit") ? "Edit" : "View"}</Link></Button>
            {plan.status === "Draft" && <Button disabled={!permissions.can("plans", "submit")} size="sm" onClick={() => setSendPlan(plan)}><Send className="mr-2 size-4"/>Send for Audit</Button>}
            {plan.status === "Shared" && approvalStatus.value === "Approved" && <Button disabled={!permissions.can("plans", "submit")} size="sm" onClick={()=>setResendPlan(plan)}><Send className="mr-2 size-4"/>Resend for Audit</Button>}
            <Button size="sm" variant="outline" disabled={!permissions.can("plans", "submit") || !permissions.canRead("audits") || plan.status === "Draft" || openAudit.isPending} title={plan.status === "Draft" ? "Send this plan for audit first" : "Open Audit Execution"} onClick={() => openAudit.mutate({ id: plan.id, data: { roleIds: [] } }, { onSuccess: audit => navigate(`/audit/audits/${audit.id}`), onError: error => toast({ title: "Unable to open Audit Execution", description: errorText(error), variant: "destructive" }) })}><ClipboardCheck className="mr-2 size-4"/>Audit</Button>
            <Button aria-label="Delete plan" disabled={!permissions.can("plans", "delete")} size="icon" variant="ghost" onClick={() => window.confirm("Soft-delete this plan?") && remove.mutate({ id: plan.id }, { onSuccess: () => refresh("Plan deleted") })}><Trash2 className="size-4"/></Button>
          </>}/>}
    {!!queuedPlans.length && <Card><CardHeader><CardTitle>Plans saved on this device</CardTitle><CardDescription>Correct rejected plans here, then save to retry synchronization. A correction to an already saved plan must be reviewed and applied to its editable draft.</CardDescription></CardHeader><CardContent className="space-y-3">{queuedPlans.map(item => <div key={item.id} className="rounded border p-3"><p className="font-medium">{item.plan.auditTitle}</p><p className="text-sm text-destructive">{item.lastError ?? "Awaiting synchronization"}</p><div className="mt-2 flex flex-wrap gap-2">{item.savedPlanConflict && <Button variant="outline" asChild><Link href={`/audit/plans/${item.id}`}>Compare saved plan</Link></Button>}<Button variant="outline" onClick={() => setCorrecting(item)}>{item.savedPlanConflict ? "Review and apply to saved draft" : "Correct queued plan"}</Button></div></div>)}</CardContent></Card>}
    <Dialog open={!!correcting} onOpenChange={isOpen => !isOpen && setCorrecting(undefined)}><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>{correcting?.savedPlanConflict ? "Review correction to saved draft" : "Correct queued Audit Plan"}</DialogTitle>{correcting?.savedPlanConflict && <p className="text-sm text-muted-foreground">Saving applies these corrections to the existing draft. If it is no longer editable, your correction stays on this device with an error.</p>}</DialogHeader>{correcting && <PlanForm key={correcting.id} initial={correcting.plan} queued queuedOperation={correcting.savedPlanConflict ? "update" : correcting.operation ?? "create"} schedules={scheduleItems ?? []} onClose={() => setCorrecting(undefined)}/>}</DialogContent></Dialog>
    <SendForAuditDialog plan={sendPlan} open={!!sendPlan} onOpenChange={isOpen => !isOpen && setSendPlan(undefined)} onSent={() => refresh("Audit sent to Audit Execution")} />
    <ResendForAuditDialog plan={resendPlan} open={!!resendPlan} onOpenChange={isOpen=>!isOpen&&setResendPlan(undefined)} onSent={()=>refresh("Audit Plan email queued")}/>
    {filtered.length > 0 && <Pager page={paged.page} total={filtered.length} onPage={setPage}/>}</div>;
}

function PlanDetail() {
  const permissions = useAuditCapabilities();
  const { id = "" } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const [sendOpen, setSendOpen] = useState(false);
  const query = useGetAuditPlan(id);
  const schedules = useListAuditSchedules({ page: 1, limit: 100, context: "plan" });
  const qc = useQueryClient();
  const { toast } = useToast();
  if (query.isLoading || query.error || !query.data) return <div className="space-y-4"><Button variant="ghost" asChild><Link href="/audit/plans"><ArrowLeft className="mr-2 size-4"/>Audit plans</Link></Button><State loading={query.isLoading} error={query.error} empty={!query.data}/></div>;
  const plan = query.data;
  const editable = plan.status === "Draft" && permissions.can("plans", "create_edit");
  return <div className="space-y-5"><Button variant="ghost" asChild><Link href="/audit/plans"><ArrowLeft className="mr-2 size-4"/>Audit plans</Link></Button><PageHeader title={plan.auditTitle} description={editable ? "Draft Audit Plan · editable" : `${plan.status} Audit Plan · read-only`} action={<div className="flex flex-wrap items-center gap-2"><AuditPlanDownload id={plan.id}/>{plan.status === "Draft" && permissions.can("plans", "submit") && <Button onClick={() => setSendOpen(true)}><Send className="mr-2 size-4"/>Send for Audit</Button>}<Badge variant={workflowTone(plan.status)}>{plan.status}</Badge></div>}/><Card><CardContent className="pt-6"><PlanForm initial={plan} readOnly={!editable} schedules={schedules.data?.items ?? []} onClose={() => navigate("/audit/plans")}/></CardContent></Card><SendForAuditDialog plan={plan} open={sendOpen} onOpenChange={setSendOpen} onSent={() => { qc.invalidateQueries({ queryKey: ["/api/audit/plans"] }); qc.invalidateQueries({ queryKey: ["/api/audit/audits"] }); void query.refetch(); toast({ title: "Audit sent to Audit Execution" }); }} /></div>;
}

function Audits() {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(""); const [filters, setFilters] = useState<ExecutionFilters>(EMPTY_EXECUTION_FILTERS);
  const { audits } = useExecutionRegister();
  const rows = useMemo(() => (audits.data ?? []).map(buildExecutionRow), [audits.data]);
  const filtered = useMemo(() => filterExecutionRows(rows, filters, search), [rows, filters, search]);
  const paged = paginate(filtered, page, PAGE_SIZE);
  const onFilters = (f: ExecutionFilters) => { setFilters(f); setPage(1); };
  return <div className="space-y-5">
    <PageHeader title="Audit execution" description="Open an audit to run meetings, checklist, findings and evidence"/>
    <div className="relative max-w-sm"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground"/><Input className="pl-9" data-testid="input-search-audits" placeholder="Search audit titles…" value={search} onChange={e=>{ setSearch(e.target.value); setPage(1); }}/></div>
    <ExecutionRegisterFilters rows={rows} filters={filters} onChange={onFilters} missingSummaries={hasMissingSummaries(rows)} onRefresh={() => void audits.refetch()}/>
    <State loading={audits.isLoading} error={audits.error} empty={!filtered.length} label={rows.length ? "No audits match the current search and filters." : "No audits found."}/>
    {audits.error && <div className="flex justify-center"><Button variant="outline" data-testid="button-retry-audits" onClick={() => void audits.refetch()}>Retry</Button></div>}
    {filtered.length > 0 && <ExecutionRegisterTable rows={paged.rows} renderActions={r => <><MarkCompleteButton audit={r.audit}/><ReportButton audit={r.audit}/><Button asChild size="sm"><Link href={`/audit/audits/${r.audit.id}`} data-testid={`link-open-workspace-${r.audit.id}`}>Open workspace</Link></Button></>}/>}
    {filtered.length > 0 && <Pager page={paged.page} total={filtered.length} onPage={setPage}/>}
  </div>;
}

function MeetingEditor({ auditId, kind, value, openingAttendees, defaultAttendees }: { auditId: string; kind: "opening" | "closing"; value?: MeetingMinutes; openingAttendees?: readonly string[]; defaultAttendees?: readonly string[] }) {
  const initialAttendees = () => value ? value.attendees : [...new Set(defaultAttendees ?? [])];
  const [form, setForm] = useState<MeetingMinutes>(value ? { ...value,
    heldAt: value.heldAtLocal ?? value.heldAt,
  } : { heldAt: "", attendees: initialAttendees(), minutes: "" });
  const [attendeePickerOpen, setAttendeePickerOpen] = useState(false);
  const qc = useQueryClient(); const { toast } = useToast();
  const permissions = useAuditCapabilities();
  const fa = useFieldAccess("audit"); const locked = !permissions.can("audits", "create_edit") || fa.readOnly("audit-execution", `${kind}Meeting`);
  const opening = useUpdateAuditOpeningMeeting(); const closing = useUpdateAuditClosingMeeting();
  const attendeeOptions = useListAuditMeetingAttendees(auditId);
  const activityMaster = useLov("activities");
  const appliedMinutesDefault = useRef(false);
  useEffect(() => {
    if (appliedMinutesDefault.current || value?.minutes?.trim()) return;
    if (activityMaster.isLoading || activityMaster.error) return;
    const targetActivityValue = kind === "opening" ? "opening_meeting" : "closing_meeting";
    const meetingRow = activityMaster.options.find(
      option => option.value.trim().toLowerCase() === targetActivityValue,
    );
    const defaultMinutes = typeof meetingRow?.metadata?.activityDefaultRemarks === "string"
      ? meetingRow.metadata.activityDefaultRemarks
      : "";
    appliedMinutesDefault.current = true;
    if (!defaultMinutes.trim()) return;
    setForm(current => (current.minutes.trim() ? current : { ...current, minutes: defaultMinutes }));
  }, [kind, value?.minutes, activityMaster.isLoading, activityMaster.error, activityMaster.options]);
  const auditContext = useGetAudit(auditId);
  const bounds = auditContext.data?.openingMeetingBounds;
  const dateError = meetingDateError(kind, form.heldAt, bounds?.fromDate, bounds?.toDate);
  const users = attendeeOptions.data ?? [];
  const selectableUsers = users.filter(user => user.canSelect !== false);
  const attendeeLabel = (id: string) => {
    const user = users.find(user => user.id.toLowerCase() === id.trim().toLowerCase());
    return user ? auditUserLabel(user.fullName, user.email) : meetingAttendeeLabel(id, users);
  };
  const toggleAttendee = (id: string) => setForm(current => ({
    ...current, attendees: current.attendees.includes(id)
      ? current.attendees.filter(value => value !== id) : [...current.attendees, id],
  }));
  const save = () => {
    if (dateError) { toast({ title: `Unable to save ${kind === "opening" ? "Opening meeting" : "Closing Meeting"}`, description: dateError, variant: "destructive" }); return; }
    if (!form.heldAt || !form.minutes) { toast({ title: "Date and minutes are required", variant: "destructive" }); return; }
    const mutation = kind === "opening" ? opening : closing;
    mutation.mutate({ id: auditId, data: form }, {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: [`/api/audit/audits/${auditId}`] });
        void qc.invalidateQueries({ queryKey: [`/api/audit/audits/${auditId}/report`] });
        toast({ title: `${kind === "opening" ? "Opening" : "Closing"} minutes saved` });
      },
      onError: error => toast({ title: "Unable to save meeting minutes", description: errorText(error), variant: "destructive" }),
    });
  };
  return <Card><CardHeader><CardTitle className="capitalize">{kind} meeting minutes</CardTitle></CardHeader><CardContent className="space-y-4">
    <MeetingHeldAt kind={kind} value={form.heldAt ?? ""} locked={locked} loading={auditContext.isLoading}
      from={bounds?.fromDate} to={bounds?.toDate} onChange={heldAt => setForm(v => ({ ...v, heldAt }))}/>
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label id={`${kind}-meeting-attendees`}>Attendees</Label>
        {!locked && form.attendees.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="h-auto px-2 py-0.5 text-xs text-muted-foreground hover:text-destructive" onClick={() => setForm(current => ({ ...current, attendees: [] }))}>
            Remove all
          </Button>
        )}
      </div>
      <Popover open={attendeePickerOpen} onOpenChange={setAttendeePickerOpen}>
        <PopoverTrigger asChild><Button type="button" variant="outline" role="combobox" aria-labelledby={`${kind}-meeting-attendees`} aria-expanded={attendeePickerOpen} disabled={locked || attendeeOptions.isLoading || !!attendeeOptions.error} className="w-full justify-between font-normal">{attendeeOptions.isLoading ? "Loading Audit users…" : `Select Audit users${form.attendees.length ? ` (${form.attendees.length} selected)` : ""}`}<ChevronDown className="ml-2 size-4 opacity-50"/></Button></PopoverTrigger>
        <PopoverContent align="start" className="w-[min(28rem,calc(100vw-2rem))] p-0"><Command><CommandInput placeholder="Search project / department users…"/><CommandList><CommandEmpty>No matching Audit users.</CommandEmpty><CommandGroup>{selectableUsers.map(user => <CommandItem key={user.id} value={`${user.fullName} ${user.email ?? ""} ${user.designation ?? ""} ${user.id}`} onSelect={() => toggleAttendee(user.id)}><Check className={`mr-2 size-4 ${form.attendees.includes(user.id) ? "opacity-100" : "opacity-0"}`}/><span>{auditUserLabel(user.fullName, user.email)}{user.designation ? <span className="text-muted-foreground"> — {user.designation}</span> : null}</span></CommandItem>)}</CommandGroup></CommandList></Command></PopoverContent>
      </Popover>
      <p className="text-xs text-muted-foreground">
        Pre-filled from Audit Plan &ldquo;5. Auditee&rdquo; by default. You can add additional Audit users from this project or department, or remove attendees.
      </p>
      {attendeeOptions.error && <p className="text-sm text-destructive">Unable to load Audit users. <button type="button" className="underline" onClick={() => void attendeeOptions.refetch()}>Retry</button></p>}
      {form.attendees.length > 0 && <div className="flex flex-wrap gap-2">{form.attendees.map(id => <Badge key={id} variant="secondary" className="gap-1.5 py-1">{attendeeLabel(id)}{!locked && <button type="button" className="text-muted-foreground hover:text-destructive" aria-label={`Remove ${attendeeLabel(id)}`} onClick={() => toggleAttendee(id)}><XCircle className="size-3.5"/></button>}</Badge>)}</div>}
    </div>
    {kind === "closing" && <NotRepresentedClosingAttendees opening={openingAttendees} closing={value || form.heldAt || form.minutes || form.attendees.length ? form.attendees : undefined}
      users={users} loading={attendeeOptions.isLoading} error={!!attendeeOptions.error}/>}
    <div><Label>Minutes</Label><Textarea rows={8} value={form.minutes} disabled={locked} onChange={e=>setForm(v=>({...v,minutes:e.target.value}))}/></div><Button onClick={save} disabled={locked || !getAuditPlanDateRange(bounds?.fromDate, bounds?.toDate) || opening.isPending || closing.isPending || attendeeOptions.isLoading || !!attendeeOptions.error}>Save minutes</Button>
  </CardContent></Card>;
}

function Checklist({ auditId, initial = [], goodPracticeOnly = false, locked = false }: {
  auditId: string; initial?: ChecklistItem[]; goodPracticeOnly?: boolean; locked?: boolean;
}) {
  const permissions = useAuditCapabilities();
  const readOnly = locked || !permissions.can("audits", "create_edit");
  const empty = () => ({ questionNumber: "", clause: "", auditArea: "", section: "", question: "", questionStatus: "Active", yesNoNa: "", description: "", auditFinding: goodPracticeOnly ? "Good Practices" : "", riskLevel: "", evidenceIds: [] as string[], files: [] as PendingChecklistEvidence[] });
  const [open, setOpen] = useState(false);
  const [importMasterOpen, setImportMasterOpen] = useState(false);
  const [activeGroupTab, setActiveGroupTab] = useState("");
  const [editing, setEditing] = useState<ChecklistItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChecklistItem | null>(null);
  const [draft, setDraft] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [pendingModalFindingChange, setPendingModalFindingChange] = useState<{
    nextFinding: string;
    previousRiskLevel: string;
  } | null>(null);
  const editingIsNaLocked = draft.yesNoNa === "NA";
  const isDraftRiskExempt = draft.auditFinding === "Not applicable" || draft.auditFinding === "Good Practices";
  const hasRiskRequiringFinding = Boolean(draft.auditFinding && !isDraftRiskExempt);
  const requiresRiskLevel = Boolean(!editingIsNaLocked && (hasRiskRequiringFinding || (editing && !isDraftRiskExempt && !(draft.yesNoNa === "Yes" && !draft.auditFinding))));
  const evidenceInput = useRef<HTMLInputElement>(null);
  const completedUploads = useRef(new Map<string, string>());
  const qc = useQueryClient();
  const { toast } = useToast();
  const areas = useLov("Audit Area");
  const evidenceParams = { recordType: "audit", recordId: auditId, page: 1, limit: 200 };
  const evidence = useListAuditEvidence(evidenceParams, {
    query: { queryKey: getListAuditEvidenceQueryKey(evidenceParams), enabled: !goodPracticeOnly },
  });
  const addItem = useCreateAuditChecklistItem();
  const editItem = useEditAuditChecklistItem();
  const deleteItem = useDeleteAuditChecklistItem();
  const intent = useCreateAuditEvidenceIntent();
  const confirm = useConfirmAuditEvidence();
  const update = (key: "questionNumber" | "clause" | "auditArea" | "section" | "question" | "yesNoNa" | "description" | "auditFinding" | "riskLevel", value: string) => setDraft(current => ({ ...current, [key]: value }));
  const removeSelectedEvidence = (clientReference: string) => {
    setDraft(current => ({ ...current, files: current.files.filter(item => item.clientReference !== clientReference) }));
    completedUploads.current.delete(clientReference);
    if (evidenceInput.current) evidenceInput.current.value = "";
  };
  const reset = () => { setOpen(false); setEditing(null); setDraft(empty()); completedUploads.current.clear(); };
  const openEdit = (item: ChecklistItem) => {
    const masterItem = item as MasterChecklistItem;
    setEditing(item);
    setDraft({
      questionNumber: masterItem.questionNumber ?? "",
      clause: item.clause ?? "", auditArea: item.auditArea ?? "",
      section: masterItem.section ?? "",
      question: item.question,
      questionStatus: masterItem.questionStatus || "Active",
      yesNoNa: masterItem.yesNoNa ?? "",
      description: item.description ?? item.notes ?? "",
      auditFinding: item.auditFinding ?? (checklistFindings.find(value => value === item.result) ?? ""),
      riskLevel: item.riskLevel ?? "",
      evidenceIds: item.evidenceIds ?? [], files: [],
    });
    completedUploads.current.clear();
    setOpen(true);
  };
  const downloadEvidence = async (storageUrl: string, fileName: string) => {
    try {
      const blob = await customFetch<Blob>(storageUrl, { responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast({ title: "Unable to download evidence", description: errorText(error), variant: "destructive" });
    }
  };
  const save = async () => {
    if (readOnly || saving) return;
    if (!draft.clause.trim() || !draft.auditArea || (!goodPracticeOnly && !draft.question.trim())) {
      toast({ title: goodPracticeOnly ? "Clause and Audit Area are required" : "Clause, Audit Area and Audit Question are required", variant: "destructive" });
      return;
    }
    if (requiresRiskLevel && !["Low", "Medium", "High"].includes(draft.riskLevel)) {
      toast({ title: "Risk Level is required", description: "Select Low, Medium or High.", variant: "destructive" });
      return;
    }
    if (!areas.options.some(area => area.value === draft.auditArea)) {
      toast({ title: "Select an active Audit Area from master data", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const fileIds = await uploadChecklistEvidence(draft.files, completedUploads.current, async ({ file, clientReference }) => {
        const type = file.type || "application/octet-stream";
        const upload = await intent.mutateAsync({ data: {
          recordType: "audit", recordId: auditId, category: "checklist",
          fileName: file.name, mimeType: type, sizeBytes: file.size, clientReference,
        } });
        await customFetch(upload.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": type } });
        await confirm.mutateAsync({ id: upload.id });
        return upload.id;
      });
      const data = {
        clause: draft.clause.trim(), auditArea: draft.auditArea,
        ...(!goodPracticeOnly ? { question: draft.question.trim() } : {}),
        description: draft.description.trim(), auditFinding: goodPracticeOnly ? "Good Practices" as const : checklistFindings.find(value => value === draft.auditFinding),
        evidenceIds: [...new Set([...draft.evidenceIds, ...fileIds])],
      };
      const resolvedRiskLevel = (isDraftRiskExempt && !editingIsNaLocked)
        ? null
        : (draft.riskLevel ? draft.riskLevel as "Low" | "Medium" | "High" : null);
      const extraFields = !goodPracticeOnly ? {
        questionNumber: draft.questionNumber.trim() || null,
        section: draft.section.trim() || null,
        ...(draft.yesNoNa ? { yesNoNa: draft.yesNoNa } : {}),
      } : {};
      const editPayload = {
        ...data,
        ...extraFields,
        riskLevel: resolvedRiskLevel as "Low" | "Medium" | "High",
      };
      const createPayload = {
        ...data,
        ...extraFields,
        riskLevel: resolvedRiskLevel,
      };
      const saved = editing
        ? await editItem.mutateAsync({ id: auditId, itemId: editing.id, data: editPayload })
        : await addItem.mutateAsync({ id: auditId, data: createPayload });
      qc.setQueryData(getGetAuditQueryKey(auditId), saved);
      void qc.invalidateQueries({ queryKey: getGetAuditQueryKey(auditId) });
      if (fileIds.length) void qc.invalidateQueries({ queryKey: ["/api/audit/evidence"] });
      toast({ title: editing ? "Checklist item updated" : "Checklist item saved" });
      reset();
    } catch (error) {
      toast({ title: "Unable to save checklist item", description: errorText(error), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  // A historical mismatch stays visible until the answer or finding is changed.
  const savedFinding = editing ? editing.auditFinding ?? editing.result ?? "" : "";
  const keepsSavedPair = Boolean(editing) && draft.auditFinding === savedFinding
    && draft.yesNoNa === ((editing as MasterChecklistItem | null)?.yesNoNa ?? "");
  const findings: string[] = [...findingsForAnswer(draft.yesNoNa)];
  if (keepsSavedPair && draft.auditFinding && !findings.includes(draft.auditFinding)) findings.push(draft.auditFinding);
  const changeAnswer = (value: string) => {
    const conflicts = findingConflictsWithAnswer(value, draft.auditFinding);
    setDraft(current => ({ ...current, yesNoNa: value, ...(conflicts ? { auditFinding: "", riskLevel: "" } : {}) }));
    if (conflicts) toast({ title: "Audit Findings cleared", description: `Select a finding that applies to "${value}".` });
  };
  const filesById = new Map((evidence.data?.items ?? []).map(file => [file.id, file]));
  const confirmDelete = () => {
    if (!deleteTarget || checklistDeletionBlockReason(deleteTarget)) return;
    deleteItem.mutate({ id: auditId, itemId: deleteTarget.id }, {
      onSuccess: audit => {
        qc.setQueryData(getGetAuditQueryKey(auditId), audit);
        void qc.invalidateQueries({ queryKey: getGetAuditQueryKey(auditId) });
        setDeleteTarget(null);
        toast({ title: "Checklist item deleted" });
      },
      onError: error => {
        void qc.invalidateQueries({ queryKey: getGetAuditQueryKey(auditId) });
        toast({ title: "Unable to delete checklist item", description: errorText(error), variant: "destructive" });
      },
    });
  };
  const openNew = () => { setEditing(null); setDraft(empty()); setOpen(true); };
  return <>
    {goodPracticeOnly ? <Button type="button" size="sm" onClick={openNew} disabled={readOnly}
      title={locked ? "This audit report is locked for approval." : readOnly ? "You do not have permission to add checklist items." : undefined}>
      <Plus className="mr-2 size-4"/>New Good Practice
    </Button> : <Card>
    <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
      <div><CardTitle>Checklist</CardTitle><CardDescription>Clause-level audit questions and findings</CardDescription></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={readOnly} onClick={() => setImportMasterOpen(true)}><ClipboardCheck className="mr-2 size-4"/>Import Checklist</Button>
        <Button onClick={openNew} disabled={readOnly}><Plus className="mr-2 size-4"/>New Item</Button>
      </div>
    </CardHeader>
    <CardContent>
      <ChecklistGroupTabs
        auditId={auditId}
        items={initial as MasterChecklistItem[]}
        activeGroupTab={activeGroupTab}
        onActiveGroupTabChange={setActiveGroupTab}
        areaLabelOf={value => areas.options.find(area => area.value === value)?.label ?? value ?? "—"}
        filesById={filesById}
        readOnly={readOnly}
        deleteBlockReasonOf={item => (deleteItem.isPending || saving) ? "Please wait for the current action to finish." : checklistDeletionBlockReason(item)}
        onDownloadEvidence={downloadEvidence}
        onOpenEdit={openEdit}
        onRequestDelete={setDeleteTarget}
        renderGeneralTable={generalItems => (
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[1400px]">
              <TableHeader><TableRow><TableHead className="w-16">Sr.No.</TableHead><TableHead>Question Number</TableHead><TableHead>Clause</TableHead><TableHead>Audit Area</TableHead><TableHead>Section</TableHead><TableHead>Audit Question</TableHead><TableHead>Status</TableHead><TableHead>Yes/No/NA</TableHead><TableHead>Description</TableHead><TableHead>Audit Findings</TableHead><TableHead>Risk Level</TableHead><TableHead>Evidence</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
              <TableBody>{generalItems.length ? generalItems.map((rawItem, idx) => {
                const item = rawItem as MasterChecklistItem;
                const currentFinding = item.auditFinding || item.result || "";
                const riskExempt = currentFinding === "Not applicable" || currentFinding === "Good Practices";
                const displayedRisk = riskExempt && item.yesNoNa !== "NA" ? "" : (item.riskLevel ?? "");
                return <TableRow key={item.id}>
                  <TableCell className="align-top font-medium tabular-nums">{idx + 1}</TableCell>
                  <TableCell className="align-top whitespace-nowrap">{item.questionNumber || "—"}</TableCell>
                  <TableCell className="align-top whitespace-nowrap">{item.clause || "—"}</TableCell>
                  <TableCell className="align-top">{areas.options.find(area => area.value === item.auditArea)?.label ?? item.auditArea ?? "—"}</TableCell>
                  <TableCell className="align-top">{item.section || "—"}</TableCell>
                  <TableCell className="min-w-64 whitespace-pre-wrap align-top">{item.question}</TableCell>
                  <TableCell className="align-top"><Badge variant={(item.questionStatus || "Active").toLowerCase() === "active" ? "outline" : "secondary"}>{item.questionStatus || "Active"}</Badge></TableCell>
                  <TableCell className="min-w-28 align-top"><ChecklistYesNoNaSelect auditId={auditId} itemId={item.id} value={item.yesNoNa} finding={item.auditFinding || item.result} readOnly={readOnly} /></TableCell>
                  <TableCell className="min-w-52 whitespace-pre-wrap align-top">{item.description || item.notes || "—"}</TableCell>
                  <TableCell className="align-top whitespace-nowrap">{currentFinding || "—"}</TableCell>
                  <TableCell className="align-top whitespace-nowrap">{displayedRisk || "—"}</TableCell>
                  <TableCell className="align-top">{item.evidenceIds?.length ? item.evidenceIds.map(id => {
                    const file = filesById.get(id);
                    return file?.storageUrl
                      ? <button key={id} type="button" className="block text-left text-primary underline" onClick={() => void downloadEvidence(file.storageUrl!, file.fileName)}>{file.fileName}</button>
                      : <span key={id} className="block text-muted-foreground">File unavailable</span>;
                  }) : "—"}</TableCell>
                  <TableCell className="align-top"><div className="flex gap-2">
                    <Button disabled={readOnly} size="sm" variant="outline" onClick={() => openEdit(item)}><Pencil className="mr-2 size-3"/>Edit</Button>
                    <Button size="sm" variant="outline" className="text-destructive" aria-label={`Delete checklist item ${item.clause ?? ""}: ${item.question}`}
                      title={checklistDeletionBlockReason(item) ?? "Delete this checklist item"}
                      disabled={readOnly || Boolean(checklistDeletionBlockReason(item)) || deleteItem.isPending || saving}
                      onClick={() => setDeleteTarget(item)}><Trash2 className="mr-2 size-3"/>Delete</Button>
                  </div></TableCell>
                </TableRow>;
              }) : <TableRow><TableCell colSpan={13} className="py-10 text-center text-muted-foreground">No checklist items yet. Select Import Checklist or New Item to add some.</TableCell></TableRow>}</TableBody>
            </Table>
          </div>
        )}
      />
    </CardContent>
    <ImportChecklistDialog
      auditId={auditId}
      open={importMasterOpen}
      onOpenChange={setImportMasterOpen}
      onImported={(savedAudit, firstGroupCode) => {
        qc.setQueryData(getGetAuditQueryKey(auditId), savedAudit);
        void qc.invalidateQueries({ queryKey: getGetAuditQueryKey(auditId) });
        if (firstGroupCode) setActiveGroupTab(`group:${firstGroupCode}`);
      }}
    />
    <Dialog open={!!deleteTarget} onOpenChange={value => { if (!value && !deleteItem.isPending) setDeleteTarget(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Delete this checklist item?</DialogTitle>
          <DialogDescription>This will permanently remove the question from this audit’s checklist. This action cannot be undone. Only items with no Audit Findings and no Evidence can be deleted.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">{deleteTarget?.clause} — {deleteTarget?.question}</p>
        <DialogFooter>
          <Button variant="outline" disabled={deleteItem.isPending} onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button variant="destructive" disabled={deleteItem.isPending} onClick={confirmDelete}>{deleteItem.isPending ? "Deleting…" : "Delete item"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </Card>}
    <Dialog open={open} onOpenChange={value => { if (!value && !saving) reset(); else if (value) setOpen(true); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{goodPracticeOnly ? "New Good Practice" : editing ? "Edit Checklist Item" : "New Checklist Item"}</DialogTitle><DialogDescription>{goodPracticeOnly ? "This item will be saved in the Checklist with Audit Findings set to Good Practices." : editing ? "Update this question and its evidence." : "Add a question and optionally attach evidence. Nothing is saved until you select Save."}</DialogDescription></DialogHeader>
        <div className="space-y-4">
          {!goodPracticeOnly && <div><Label htmlFor="checklist-question-number">Question Number</Label><Input id="checklist-question-number" value={draft.questionNumber} disabled={Boolean((editing as MasterChecklistItem | null)?.masterQuestionId)} onChange={event => update("questionNumber", event.target.value)} placeholder="Enter question number"/></div>}
          <div><Label htmlFor="checklist-clause">Clause *</Label><Input id="checklist-clause" value={draft.clause} onChange={event => update("clause", event.target.value)} placeholder="Enter audit clause"/></div>
          <div><Label>Audit Area *</Label><Select value={draft.auditArea} onValueChange={value => update("auditArea", value)} disabled={areas.isLoading || !!areas.error}><SelectTrigger><SelectValue placeholder="Select Audit Area"/></SelectTrigger><SelectContent>{areas.options.map(area => <SelectItem key={area.value} value={area.value}>{area.label}</SelectItem>)}</SelectContent></Select>{areas.error && <p className="mt-1 text-sm text-destructive">Unable to load Audit Area master data. <button type="button" className="underline" onClick={() => areas.refetch()}>Retry</button></p>}{!areas.isLoading && !areas.error && !areas.options.length && <p className="mt-1 text-sm text-muted-foreground">No active Audit Area values are configured in master data.</p>}</div>
          {!goodPracticeOnly && <div><Label htmlFor="checklist-section">Section</Label><Input id="checklist-section" value={draft.section} onChange={event => update("section", event.target.value)} placeholder="Enter section"/></div>}
          {!goodPracticeOnly && <div><Label htmlFor="checklist-question">Audit Question *</Label><Textarea id="checklist-question" rows={4} value={draft.question} onChange={event => update("question", event.target.value)} placeholder="Enter the audit question"/></div>}
          {!goodPracticeOnly && <div><Label>Status</Label><div className="mt-1"><Badge variant={(draft.questionStatus || "Active").toLowerCase() === "active" ? "outline" : "secondary"}>{draft.questionStatus || "Active"}</Badge></div></div>}
          {!goodPracticeOnly && <div><Label htmlFor="checklist-yes-no-na">Yes/No/NA</Label><Select value={draft.yesNoNa || ""} onValueChange={changeAnswer}><SelectTrigger id="checklist-yes-no-na"><SelectValue placeholder="Select"/></SelectTrigger><SelectContent>{YES_NO_NA_OPTIONS.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>}
          <div><Label htmlFor="checklist-description">Description</Label><Textarea id="checklist-description" rows={4} value={draft.description} disabled={editingIsNaLocked} onChange={event => update("description", event.target.value)} placeholder="Description or findings"/></div>
          <div><Label>Audit Findings</Label>{goodPracticeOnly ? <p className="mt-1 text-sm">Good Practices</p> : <><Select value={draft.auditFinding} disabled={editingIsNaLocked} onValueChange={value => {
            if (value === "Not applicable" || value === "Good Practices") {
              if (draft.riskLevel) {
                setPendingModalFindingChange({ nextFinding: value, previousRiskLevel: draft.riskLevel });
                return;
              }
              setDraft(current => ({ ...current, auditFinding: value, riskLevel: "" }));
              return;
            }
            update("auditFinding", value);
          }}><SelectTrigger><SelectValue placeholder="Select a finding (optional)"/></SelectTrigger><SelectContent>{findings.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select>{draft.auditFinding && !editingIsNaLocked && <button type="button" className="mt-1 text-xs text-muted-foreground underline" onClick={() => update("auditFinding", "")}>Clear selection</button>}</>}</div>
          <div><Label htmlFor="checklist-risk-level">Risk Level{requiresRiskLevel ? " *" : ""}</Label><Select value={isDraftRiskExempt && !editingIsNaLocked ? "" : (draft.riskLevel || "")} disabled={editingIsNaLocked || isDraftRiskExempt} onValueChange={value => update("riskLevel", value)}><SelectTrigger id="checklist-risk-level" data-testid="select-checklist-risk-level" aria-required={requiresRiskLevel}><SelectValue placeholder={isDraftRiskExempt && !editingIsNaLocked ? "" : "Select risk level"}/></SelectTrigger><SelectContent>{["Low", "Medium", "High"].map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-2">
            <Label htmlFor="checklist-evidence">Evidence (optional — attach to this item)</Label>
            {draft.evidenceIds.map(id => <div key={id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-all">{filesById.get(id)?.fileName ?? "Attached file"}</span>
              <Button type="button" size="sm" variant="outline" className="shrink-0 text-destructive" disabled={saving || editingIsNaLocked}
                aria-label={`Remove attached evidence ${filesById.get(id)?.fileName ?? id}`}
                onClick={() => setDraft(current => ({ ...current, evidenceIds: current.evidenceIds.filter(value => value !== id) }))}>
                <XCircle className="mr-2 size-3"/>Remove
              </Button>
            </div>)}
            <Input ref={evidenceInput} id="checklist-evidence" type="file" multiple disabled={saving || editingIsNaLocked}
              accept="image/*,.xlsx,.xls,.doc,.docx,.pdf,.ppt,.pptx"
              onChange={event => {
                const files = Array.from(event.target.files ?? []);
                setDraft(current => ({ ...current, files: appendChecklistEvidence(current.files, files) }));
                event.target.value = "";
              }}/>
            <p className="text-xs text-muted-foreground">Select multiple files at once, or choose more files to add to your selection. Files, including Excel files, will be stored as evidence when you save this item.</p>
            {draft.files.length > 0 && <p className="text-sm font-medium">Selected files ({draft.files.length})</p>}
            {draft.files.map(({ file, clientReference }) => <div key={clientReference} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-all">{file.name}</span>
              <Button type="button" size="sm" variant="outline" className="shrink-0 text-destructive" disabled={saving}
                aria-label={`Remove selected evidence ${file.name}`} onClick={() => removeSelectedEvidence(clientReference)}>
                <XCircle className="mr-2 size-3"/>Remove
              </Button>
            </div>)}
            <p className="text-xs text-muted-foreground">Removing an attached file takes effect when you save changes. Cancel keeps the existing attachments. The stored file itself is not deleted.</p>
          </div>
        </div>
        <DialogFooter><Button variant="outline" disabled={saving} onClick={reset}>Cancel</Button><Button disabled={readOnly || saving || areas.isLoading || !!areas.error} onClick={save}>{saving ? "Saving…" : editing ? "Save Changes" : "Save"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(pendingModalFindingChange)} onOpenChange={value => { if (!value) setPendingModalFindingChange(null); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirm Audit Findings Change</DialogTitle>
          <DialogDescription>
            Changing Audit Findings to &ldquo;{pendingModalFindingChange?.nextFinding}&rdquo; will clear the current Risk Level ({pendingModalFindingChange?.previousRiskLevel}) and disable the Risk Level field. Do you want to accept this change?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setPendingModalFindingChange(null)}>Cancel</Button>
          <Button type="button" onClick={() => {
            if (!pendingModalFindingChange) return;
            const { nextFinding } = pendingModalFindingChange;
            setPendingModalFindingChange(null);
            setDraft(current => ({ ...current, auditFinding: nextFinding, riskLevel: "" }));
          }}>Accept</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

function AuditWorkspace() {
  const {id=""}=useParams<{id:string}>(); const query=useGetAudit(id);
  if(query.isLoading||query.error||!query.data)return <div className="space-y-4"><Button variant="ghost" asChild><Link href="/audit/audits"><ArrowLeft className="mr-2 size-4"/>Audits</Link></Button><State loading={query.isLoading} error={query.error} empty={!query.data}/></div>;
  const audit=query.data;
  const reportLocked = audit.reportApproval?.status === "Pending approval" || audit.reportApproval?.status === "Approved";
  const isProcessAudit = (audit as typeof audit & { isProcessAudit?: boolean }).isProcessAudit === true;
  return <div className="space-y-5"><Button variant="ghost" asChild><Link href="/audit/audits"><ArrowLeft className="mr-2 size-4"/>All audits</Link></Button><PageHeader title={audit.title} description={`Execution workspace · ${audit.status}`} action={<div className="flex flex-wrap gap-2"><MarkCompleteButton audit={audit}/><ReportButton audit={audit}/><AttendanceRegisterButton auditId={audit.id}/></div>}/><Tabs defaultValue="overview"><TabsList className="h-auto flex-wrap"><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="checklist">Checklist</TabsTrigger><TabsTrigger value="opening">Opening meeting</TabsTrigger><TabsTrigger value="findings">Findings</TabsTrigger><TabsTrigger value="evidence">Additional Documents</TabsTrigger><TabsTrigger value="closing">Closing meeting</TabsTrigger><TabsTrigger value="report-details">Report details</TabsTrigger></TabsList>
    <TabsContent value="overview"><Card><CardHeader><CardTitle>Audit overview</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-3"><div><Label>Status</Label><div><Badge>{audit.status}</Badge></div></div><AuditOverviewReferences audit={audit}/><div><Label>Started</Label><p>{date(audit.startedAt)}</p></div><div><Label>Completed</Label><p>{date(audit.closedAt)}</p></div><div><Label>Checklist</Label><p>{audit.checklist?.length??0} items</p></div></CardContent></Card></TabsContent>
    <TabsContent value="checklist">{reportLocked && <p role="status" className="mb-3 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">{audit.reportApproval?.status === "Approved" ? "This Audit Report is approved, so the checklist can no longer be edited." : "This Audit Report is pending approval, so the checklist is locked. An approver must send it back before you can make changes."}</p>}<Checklist auditId={id} locked={reportLocked} initial={(audit.checklist??[]).filter(item => item.source !== "finding")}/></TabsContent><TabsContent value="opening"><MeetingEditor key={`${audit.id}-opening`} auditId={id} kind="opening" value={audit.openingMeeting} defaultAttendees={audit.planAuditeeUserIds}/></TabsContent><TabsContent value="findings"><FindingsGrid auditId={id} items={audit.checklist??[]} auditTitle={audit.title} registerRows={audit.findingRegister} awaitingSubmission={!audit.reportApproval || ["Not submitted", "Sent back"].includes(audit.reportApproval.status)}/></TabsContent>
    <TabsContent value="evidence"><div className="space-y-4"><AdditionalDocumentSections auditId={id} documents={audit.additionalDocuments} checklist={audit.checklist ?? []} isProcessAudit={isProcessAudit}
      addGoodPractice={<Checklist auditId={id} goodPracticeOnly locked={reportLocked}/>}/><AuditAttachments auditId={id}/></div></TabsContent>
    <TabsContent value="closing"><MeetingEditor key={`${audit.id}-closing`} auditId={id} kind="closing" value={audit.closingMeeting} openingAttendees={audit.openingMeeting?.attendees} defaultAttendees={audit.planAuditeeUserIds}/></TabsContent><TabsContent value="report-details"><AuditReportDetailsEditor audit={audit}/></TabsContent></Tabs></div>;
}

function CarEditor({car,onClose}:{car:CorrectiveActionReport;onClose:()=>void}) {
  const [form,setForm]=useState(car);const mutation=useUpdateCorrectiveActionReport();const qc=useQueryClient();const {toast}=useToast();
  const fc=useFieldControls("audit","car"); const ro=(key:string)=>fc.fieldProps(key).disabled; const req=(key:string)=>fc.fieldProps(key).required;
  const save=()=>{const missing=fc.mandatoryFieldKeys().filter(key=>{const value=(form as unknown as Record<string,unknown>)[key];return value==null||(typeof value==="string"&&!value.trim());});if(missing.length){toast({title:"Complete mandatory fields",description:`Required by your administrator: ${missing.join(", ")}`,variant:"destructive"});return;}mutation.mutate({id:car.id,data:form},{onSuccess:()=>{qc.invalidateQueries({queryKey:["/api/audit/cars"]});toast({title:"CAR updated"});onClose();}})};
  return <div className="space-y-3"><div><Label>{responseFieldLabels.rootCause}{req("rootCause") ? " *" : ""}</Label><Textarea value={form.rootCause??""} disabled={ro("rootCause")} onChange={e=>setForm(v=>({...v,rootCause:e.target.value}))}/></div><div><Label>{responseFieldLabels.correction}{req("correction") ? " *" : ""}</Label><Textarea value={form.correction??""} disabled={ro("correction")} onChange={e=>setForm(v=>({...v,correction:e.target.value}))}/></div><div><Label>{responseFieldLabels.correctiveAction}{req("correctiveAction") ? " *" : ""}</Label><Textarea value={form.correctiveAction??""} disabled={ro("correctiveAction")} onChange={e=>setForm(v=>({...v,correctiveAction:e.target.value}))}/></div><DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save response</Button></DialogFooter></div>;
}

function Cars() {
  return <CarRegister/>;
}

function CarActionDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const query = useGetCorrectiveActionReport(id, { query: { queryKey: getGetCorrectiveActionReportQueryKey(id), refetchInterval: 20_000 } });
  const qc = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const car = query.data;
  return <div className="space-y-5">
    <Button variant="ghost" asChild><Link href="/audit/my-actions"><ArrowLeft className="mr-2 size-4"/>For my Action</Link></Button>
    <PageHeader title="Corrective action" description="Complete or review this assigned corrective action."/>
    <State loading={query.isLoading} error={query.error} empty={!car} label="Corrective action not found."/>
    {car && <Card><CardContent className="space-y-5 pt-6">
      <div><div className="flex flex-wrap gap-2"><Badge variant={workflowTone(car.status)}>{car.status}</Badge>{car.extensionStatus && <Badge variant="outline">Extension {car.extensionStatus}</Badge>}</div>
        <h2 className="mt-3 text-lg font-semibold">{car.responsibleDepartment}</h2>
        <p className="text-sm text-muted-foreground">Due {date(car.dueDate)}</p></div>
      <div className="grid gap-4 text-sm md:grid-cols-3">
        <div><p className="font-medium">{responseFieldLabels.rootCause}</p><p className="whitespace-pre-wrap">{car.rootCause || "Not provided"}</p></div>
        <div><p className="font-medium">{responseFieldLabels.correction}</p><p className="whitespace-pre-wrap">{car.correction || "Not provided"}</p></div>
        <div><p className="font-medium">{responseFieldLabels.correctiveAction}</p><p className="whitespace-pre-wrap">{car.correctiveAction || "Not provided"}</p></div>
      </div>
      {car.reviewComments && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm"><b>Review{car.reviewOutcome ? ` (${car.reviewOutcome})` : ""}:</b> {car.reviewComments}</p>}
      <CarApprovalDetails car={car}/>
      <div className="flex flex-wrap gap-2">
        {car.canRespond && ["Open", "Draft", "Rejected", "Returned for query", "Returned for rework"].includes(car.status) && <Button variant="outline" onClick={() => setEditing(true)}>Edit response</Button>}
        {car.canReview && car.status === "Submitted" && <Button onClick={() => setReviewing(true)}>Review</Button>}
      </div>
    </CardContent></Card>}
    {car && editing && <CarResponseDialog car={car} open onClose={() => setEditing(false)}/>}
    {car && reviewing && <CarReviewDialog car={car} open onClose={() => setReviewing(false)}/>}
  </div>;
}

function Reports() {
  return <AuditReports/>;
}

function Missing() { return <Card><CardContent className="py-14 text-center"><XCircle className="mx-auto mb-3 size-8 text-muted-foreground"/><h2 className="font-semibold">Audit page not found</h2><Button className="mt-4" asChild><Link href="/audit">Return to dashboard</Link></Button></CardContent></Card>; }

function AuditPlanAutoSync() {
  const qc = useQueryClient();
  const { toast } = useToast();
  useEffect(() => {
    const sync = async () => {
      const result = await syncQueuedAuditPlans();
      if (result.synced) {
        qc.invalidateQueries({ queryKey: ["/api/audit/plans"] });
        toast({ title: `${result.synced} offline Audit Plan${result.synced === 1 ? "" : "s"} synchronized` });
      }
      if (result.failed) toast({ title: "Some offline Audit Plans need correction", description: `${result.errors?.[0] ?? "Synchronization failed."} Open Audit Plans and choose Correct queued plan. Your data remains saved on this device.`, variant: "destructive" });
    };
    void sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [qc, toast]);
  return null;
}

function AuditAccessBoundary({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const capabilities = useAuditCapabilities();
  if (capabilities.isLoading) return <State loading error={null} empty={false}/>;
  if (capabilities.error) return <Card><CardContent className="space-y-3 py-10"><p>Audit access controls could not be loaded.</p><Button onClick={() => void capabilities.refetch()}>Retry</Button></CardContent></Card>;
  if (!capabilities.canOpen(location)) return <Card><CardContent className="py-10 text-center">Your role does not have view access to this Audit module.</CardContent></Card>;
  return <>{children}</>;
}

export function AuditRoutes() {
  const [location] = useLocation();
  if (location === "/audit/findings" || location.startsWith("/audit/findings/")) return <Redirect to="/audit/audits" replace/>;
  return <Layout><AuditAccessBoundary><AuditPlanAutoSync/><Switch>
    <Route path="/audit" component={Dashboard}/>
    <Route path="/audit/my-actions" component={MyActions}/>
    <Route path="/audit/schedules/:parentId" component={Schedules}/>
    <Route path="/audit/schedules" component={Programmes}/>
    <Route path="/audit/plans/:id" component={PlanDetail}/>
    <Route path="/audit/plans" component={Plans}/>
    <Route path="/audit/audits/:id/report" component={AuditReportPage}/>
    <Route path="/audit/audits/:id" component={AuditWorkspace}/>
    <Route path="/audit/audits" component={Audits}/>
    <Route path="/audit/cars/:id" component={CarActionDetail}/>
    <Route path="/audit/cars" component={Cars}/>
    <Route path="/audit/reports" component={Reports}/>
    <Route><Missing/></Route>
  </Switch></AuditAccessBoundary></Layout>;
}
