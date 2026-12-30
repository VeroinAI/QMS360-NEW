import { describe, expect, it, vi } from 'vitest';
import { and, eq, getTableColumns } from 'drizzle-orm';
import {
  db, organizationSettings, lessonLearnedForms, users, projects, qaqcReportSubmissions,
} from '@workspace/db';
import {
  SOURCE_CATALOG, blankWizardState, buildDraft, definitionMatchesEvent, unknownEmailTemplateFields,
  findSource, sampleValue, sourcesForWorkspace,
  type PlaceholderDefinition,
} from '@workspace/field-controls';
import {
  compatiblePlaceholderNames, definitionInput, getOrganizationEmailAppLink, listPlaceholderDefinitions,
  readPlaceholderRegistry, ruleReferencesPlaceholder, validateAppLinkReference, validateCustomRuleTemplate,
  registryBrandingUpdate,
} from './email-placeholder-registry';
import {
  EMAIL_PLACEHOLDER_TABLES, formatPlaceholderValue, prepareCustomPlaceholderValues, renderCustomPlaceholderValues,
} from './email-placeholder-values';
import { enqueueEmail } from './email-queue';

const org = '11111111-1111-4111-8111-111111111111';
const otherOrg = '22222222-2222-4222-8222-222222222222';
const entityId = '33333333-3333-4333-8333-333333333333';
const userId = '44444444-4444-4444-8444-444444444444';
const eventType = 'lessons.lesson_form.submit';
function definition(sourceKey = 'lesson_form_title', active = true): PlaceholderDefinition {
  return { ...buildDraft({ ...blankWizardState('lessons'), sourceKey }, null, '2026-10-12T12:00:00Z', sourceKey), active };
}

function fixture(definitions: PlaceholderDefinition[], extra = new Map<any, any[]>()) {
  const sqlQueries: Array<{ sql: string; params: unknown[] }> = [];
  const rows = new Map<any, any[]>([
    [organizationSettings, [{ organizationId: org, branding: { emailPlaceholders: definitions } }]],
    ...extra,
  ]);
  const fake = {
    select: (fields?: any) => ({
      from: (table: any) => {
        let condition: any;
        const chain = {
          where: (value: any) => { condition = value; return chain; },
          orderBy: () => chain,
          limit: async () => {
            const query = db.select(fields).from(table).where(condition).toSQL();
            sqlQueries.push(query);
            const matched = (rows.get(table) ?? []).filter(row =>
              (!row.organizationId || query.params.includes(row.organizationId)) && (!row.id || query.params.includes(row.id)));
            if (!fields) return matched;
            return matched.map(row => Object.fromEntries(Object.entries(fields).map(([key, column]: [string, any]) => {
              const prop = Object.entries(getTableColumns(table)).find(([, c]) => c === column)?.[0];
              return [key, prop ? row[prop] : undefined];
            })));
          },
        };
        return chain;
      },
    }),
  };
  return { fake: fake as unknown as typeof db, sqlQueries };
}

describe('Shared approved placeholder catalog', () => {
  it('every record source points to a real approved column', () => {
    for (const source of SOURCE_CATALOG.filter(s => s.origin === 'record')) {
      const parts = source.schemaRef.split('.');
      const table = EMAIL_PLACEHOLDER_TABLES[parts.slice(0, -1).join('.')];
      expect(table, source.schemaRef).toBeDefined();
      expect(Object.values(getTableColumns(table)).some(c => c.name === parts.at(-1)), source.schemaRef).toBe(true);
    }
  });
  it('keeps workspace/event boundaries including Document governance', () => {
    const d = definition();
    expect(definitionMatchesEvent(d, eventType)).toBe(true);
    expect(definitionMatchesEvent(d, 'audit.audit_plan.create')).toBe(false);
    expect(definitionMatchesEvent(d, 'lessons.field_controls.update')).toBe(false);
    expect(definitionMatchesEvent({ ...d, applicability: 'selected', eventIds: ['lessons.lesson_form.create'] }, eventType)).toBe(false);
  });
});

describe('Monthly Report placeholders', () => {
  const projectId = '55555555-5555-4555-8555-555555555555';
  const monthlyDefinition = (key: string): PlaceholderDefinition => ({
    ...buildDraft({ ...blankWizardState('qaqc'), sourceKey: `monthly_report_${key}`,
      format: key === 'submitted_at' ? 'date_iso' : 'plain' }, null, '2026-11-16T12:00:00Z', key),
    active: true,
  });
  const definitions = ['project_name', 'submitted_at', 'period', 'send_back_comments'].map(monthlyDefinition);
  const template = { bodyTemplate: definitions.map(d => `{${d.name}}`).join(' | ') };
  const saved = {
    id: entityId, organizationId: org, reportType: 'monthly', projectId,
    period: '2026-09-01', submittedAt: new Date('2026-10-03T12:30:00Z'),
    state: 'sent_back', reviewComments: 'Please correct the inspection totals.',
  };
  const sendBack = 'qaqc.monthly_report.send_back';

  it('exposes Monthly Report sources only to compatible events and comments only to send-back', () => {
    for (const d of definitions) {
      expect(definitionMatchesEvent(d, sendBack)).toBe(true);
      for (const event of ['qaqc.daily_report.send_back', 'qaqc.csat_report.submit', 'qaqc.metric.create', 'audit.monthly_report.send_back'])
        expect(definitionMatchesEvent(d, event)).toBe(false);
    }
    const comments = definitions[3]!;
    for (const event of ['qaqc.monthly_report.submit', 'qaqc.monthly_report.approve', 'qaqc.monthly_report.approved_final'])
      expect(definitionMatchesEvent(comments, event)).toBe(false);
    expect(sampleValue(findSource('qaqc', 'monthly_report_period')!, 'plain')).toBe('September, 2026');
  });

  it('resolves actual project, submission date, month and event comments into queued email', async () => {
    const { fake, sqlQueries } = fixture(definitions, new Map<any, any[]>([
      [projects, [{ id: projectId, organizationId: org, name: 'Actual Project' }]],
    ]));
    const queued: any[] = [];
    (fake as any).insert = () => ({ values: async (rows: any[]) => queued.push(...rows) });
    await enqueueEmail(fake, {
      organizationId: org, recipientIds: [], recipients: [{ email: 'reviewer@example.test' }],
      subject: 'Monthly report sent back', text: 'Default', ruleTemplate: template,
      placeholderEvent: { eventType: sendBack, entityId, record: saved },
      context: { app: 'qaqc', eventType: sendBack, entityId },
    });
    expect(queued[0].bodyText).toBe('Actual Project | 2026-10-03 | September, 2026 | Please correct the inspection totals.');
    const projectQuery = sqlQueries.find(q => q.sql.includes('"shared"."projects"'))!;
    expect(projectQuery.params).toContain(org);
    expect(projectQuery.params).toContain(projectId);
    expect(projectQuery.sql).toContain('"deleted_at" is null');
  });

  it('loads a partial snapshot from the same organization and preserves explicit missing values', async () => {
    const { fake, sqlQueries } = fixture(definitions, new Map<any, any[]>([
      [qaqcReportSubmissions, [saved]],
      [projects, [{ id: projectId, organizationId: org, name: 'Actual Project' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: sendBack, entityId, record: { id: entityId, organizationId: org, submittedAt: null },
    }, template);
    expect(render({ email: 'user@example.test' })).toMatchObject({
      qaqc_monthly_report_project_name: 'Actual Project',
      qaqc_monthly_report_submitted_at: 'Not available',
      qaqc_monthly_report_period: 'September, 2026',
      qaqc_monthly_report_send_back_comments: saved.reviewComments,
    });
    expect(sqlQueries.some(q => q.params.includes('monthly') && q.params.includes(org))).toBe(true);
  });

  it('does not expose other-organization data or Daily/CSAT records as Monthly Reports', async () => {
    for (const reportType of ['daily', 'csat']) {
      const { fake } = fixture(definitions);
      const render = await prepareCustomPlaceholderValues(fake, org, {
        eventType: sendBack, entityId, record: { ...saved, reportType },
      }, template);
      expect(Object.values(render({ email: 'user@example.test' })).every(v => v === 'Not available')).toBe(true);
    }
    const { fake } = fixture(definitions, new Map<any, any[]>([
      [qaqcReportSubmissions, [{ ...saved, organizationId: otherOrg }]],
      [projects, [{ id: projectId, organizationId: otherOrg, name: 'Private project' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: sendBack, entityId, record: { ...saved, organizationId: otherOrg },
    }, template);
    expect(Object.values(render({ email: 'user@example.test' })).every(v => v === 'Not available')).toBe(true);
  });

  it('uses fallbacks for unassigned projects, invalid periods, empty dates and non-send-back state', async () => {
    const { fake } = fixture(definitions);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: sendBack, entityId, record: {
        ...saved, projectId: null, submittedAt: null, period: '2026-13-01',
        state: 'approved', reviewComments: 'Approval must not appear as send-back.',
      },
    }, template);
    expect(Object.values(render({ email: 'user@example.test' })).every(v => v === 'Not available')).toBe(true);
  });
});

describe('Daily Report placeholders', () => {
  const projectId = '55555555-5555-4555-8555-555555555555';
  const definitions = ['project_name', 'period', 'created_by', 'send_back_comments'].map(key => ({
    ...buildDraft({ ...blankWizardState('docgov'), sourceKey: `daily_report_${key}`,
      format: key === 'period' ? 'date_dmy' as const : 'plain' as const },
    null, '2026-11-16T12:00:00Z', key), active: true,
  }));
  const template = { bodyTemplate: definitions.map(d => `{${d.name}}`).join(' | ') };
  const sendBack = 'qaqc.daily_report.send_back';
  const saved = {
    id: entityId, organizationId: org, reportType: 'daily', projectId, createdById: userId,
    period: '2026-11-15', state: 'sent_back', reviewComments: 'Correct the drawing totals.',
  };
  const data = () => new Map<any, any[]>([
    [qaqcReportSubmissions, [saved]],
    [projects, [{ id: projectId, organizationId: org, name: 'Daily Project' }]],
    [users, [{ id: userId, organizationId: org, fullName: 'Original Creator' }]],
  ]);

  it('isolates Daily sources from Monthly, CSAT and log events and restricts comments to Send Back', () => {
    for (const d of definitions) {
      expect(definitionMatchesEvent(d, sendBack)).toBe(true);
      for (const event of ['qaqc.monthly_report.send_back', 'qaqc.csat_report.submit', 'qaqc.document_governance.create', 'audit.daily_report.send_back'])
        expect(definitionMatchesEvent(d, event)).toBe(false);
    }
    for (const action of ['submit', 'approve', 'approved_final'])
      expect(definitionMatchesEvent(definitions[3]!, `qaqc.daily_report.${action}`)).toBe(false);
  });

  it('queues the actual project, selected report date, original creator and send-back comments', async () => {
    const { fake, sqlQueries } = fixture(definitions, data());
    const queued: any[] = [];
    (fake as any).insert = () => ({ values: async (rows: any[]) => queued.push(...rows) });
    await enqueueEmail(fake, {
      organizationId: org, recipientIds: [], recipients: [{ email: 'recipient@example.test' }],
      subject: 'Daily sent back', text: 'Default', ruleTemplate: template,
      placeholderEvent: { eventType: sendBack, entityId, record: saved, actorId: entityId },
      context: { app: 'qaqc', eventType: sendBack, entityId },
    });
    expect(queued[0].bodyText).toBe('Daily Project | 15/11/2026 | Original Creator | Correct the drawing totals.');
    for (const table of ['"shared"."projects"', '"shared"."users"']) {
      const query = sqlQueries.find(q => q.sql.includes(table))!;
      expect(query.params).toContain(org);
      expect(query.sql).toContain('"deleted_at" is null');
    }
  });

  it('loads partial snapshots with Daily type and organization scope and retains explicit nulls', async () => {
    const { fake, sqlQueries } = fixture(definitions, data());
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: sendBack, entityId, record: { id: entityId, organizationId: org, createdById: null },
    }, template);
    expect(render({ email: 'user@example.test' })).toEqual({
      docgov_daily_report_project_name: 'Daily Project',
      docgov_daily_report_period: '15/11/2026',
      docgov_daily_report_created_by: 'Not available',
      docgov_daily_report_send_back_comments: saved.reviewComments,
    });
    expect(sqlQueries.some(q => q.params.includes('daily') && q.params.includes(org))).toBe(true);
  });

  it('resolves saved records without a snapshot', async () => {
    const { fake } = fixture(definitions, data());
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType: sendBack, entityId }, template);
    expect(Object.values(render({ email: 'user@example.test' }))).toEqual([
      'Daily Project', '15/11/2026', 'Original Creator', saved.reviewComments,
    ]);
  });

  it('does not expose Monthly, CSAT or foreign-organization records', async () => {
    for (const reportType of ['monthly', 'csat']) {
      const { fake } = fixture(definitions);
      const render = await prepareCustomPlaceholderValues(fake, org, {
        eventType: sendBack, entityId, record: { ...saved, reportType },
      }, template);
      expect(Object.values(render({ email: 'user@example.test' })).every(v => v === 'Not available')).toBe(true);
    }
    const { fake } = fixture(definitions, new Map<any, any[]>([
      [qaqcReportSubmissions, [{ ...saved, organizationId: otherOrg }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: sendBack, entityId, record: { ...saved, organizationId: otherOrg },
    }, template);
    expect(Object.values(render({ email: 'user@example.test' })).every(v => v === 'Not available')).toBe(true);
  });

  it('uses fallbacks for missing names, invalid dates and approval remarks', async () => {
    const { fake } = fixture(definitions, new Map<any, any[]>([
      [projects, [{ id: projectId, organizationId: otherOrg, name: 'Foreign Project' }]],
      [users, [{ id: userId, organizationId: otherOrg, fullName: 'Foreign User' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: sendBack, entityId, record: { ...saved, period: '2026-02-30', state: 'approved', reviewComments: 'Approval only' },
    }, template);
    expect(Object.values(render({ email: 'user@example.test' })).every(v => v === 'Not available')).toBe(true);
  });
});

describe('Activation and rendering', () => {
  it('queues personalized subject/body values and deactivation changes only subsequent messages', async () => {
    const title = definition();
    const recipient = definition('recipient_full_name');
    const definitions = [title, recipient];
    const { fake } = fixture(definitions);
    const queued: Array<{ subject: string; bodyText: string }> = [];
    (fake as any).insert = () => ({ values: async (rows: any[]) => queued.push(...rows) });
    const input = {
      organizationId: org, recipientIds: [], recipients: [
        { name: 'Recipient One', email: 'one@example.test' }, { name: 'Recipient Two', email: 'two@example.test' },
      ],
      subject: 'Default', text: 'Default',
      ruleTemplate: { subjectTemplate: `{${title.name}}`, bodyTemplate: `Dear {${recipient.name}}, {${title.name}}` },
      placeholderEvent: { eventType, entityId, record: { id: entityId, organizationId: org, title: 'Saved lesson title' } },
      context: { eventType, app: 'lessons', entityId },
    };
    await expect(enqueueEmail(fake, input)).resolves.toEqual({ queued: 2 });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ subject: 'Saved lesson title', bodyText: 'Dear Recipient One, Recipient Two, Saved lesson title' });
    title.active = false;
    title.fallback = 'Unavailable title';
    await enqueueEmail(fake, input);
    expect(queued[1].subject).toBe('Unavailable title');
    expect(queued[0].subject).toBe('Saved lesson title');
  });
  it('resolves active values in subject and body, but inactive definitions use fallback without reading value', () => {
    const getter = vi.fn(() => 'Actual lesson title');
    const d = definition();
    expect(renderCustomPlaceholderValues([d], eventType, getter)[d.name]).toBe('Actual lesson title');
    getter.mockClear();
    expect(renderCustomPlaceholderValues([{ ...d, active: false, fallback: 'Disabled' }], eventType, getter)[d.name]).toBe('Disabled');
    expect(getter).not.toHaveBeenCalled();
  });
  it('does not resolve cross-workspace or incompatible events', () => {
    expect(renderCustomPlaceholderValues([definition()], 'audit.audit_plan.create', () => 'private')).toEqual({});
  });
  it('does not mistake zero for an empty value', () => {
    expect(formatPlaceholderValue(0, 'plain', 'Missing')).toBe('0');
    expect(formatPlaceholderValue(0, 'decimal_2', 'Missing')).toBe('0.00');
    expect(formatPlaceholderValue(false, 'plain', 'Missing')).toBe('false');
  });
  it('uses fallback for null, empty, invalid numbers and invalid dates', () => {
    for (const v of [null, undefined, '']) expect(formatPlaceholderValue(v, 'plain', 'Missing')).toBe('Missing');
    expect(formatPlaceholderValue('bad', 'decimal_2', 'Missing')).toBe('Missing');
    expect(formatPlaceholderValue('2026-02-30', 'date_dmy', 'Missing')).toBe('Missing');
  });
  it('formats dates without changing their calendar day and formats decimal and grouped numbers', () => {
    expect(formatPlaceholderValue('2026-10-12', 'date_dmy', 'Missing')).toBe('12/10/2026');
    expect(formatPlaceholderValue('2026-10-12T09:15:00', 'datetime', 'Missing')).toBe('12/10/2026 09:15');
    expect(formatPlaceholderValue('2026-10-12', 'date_long', 'Missing')).toBe('12 October 2026');
    expect(formatPlaceholderValue('12.75', 'decimal_0', 'Missing')).toBe('13');
    expect(formatPlaceholderValue(1284, 'number_grouped', 'Missing')).toBe('1,284');
  });
  it('resolves record fields from a tenant-scoped event record query', async () => {
    const d = definition();
    const { fake, sqlQueries } = fixture([d], new Map([[lessonLearnedForms, [{ id: entityId, organizationId: org, title: 'Actual title' }]]]));
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType, entityId }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'example@example.test' })[d.name]).toBe('Actual title');
    expect(sqlQueries[1].params).toContain(org);
    expect(sqlQueries[1].params).toContain(entityId);
    expect(sqlQueries[1].sql).toContain('"organization_id"');
  });
  it('ignores a foreign-organization snapshot and uses the authorized record', async () => {
    const d = definition();
    const { fake } = fixture([d], new Map([[lessonLearnedForms, [{ id: entityId, organizationId: org, title: 'Authorized' }]]]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: otherOrg, title: 'Foreign' },
    }, { subjectTemplate: `{${d.name}}` });
    expect(render({ email: 'example@example.test' })[d.name]).toBe('Authorized');
  });
  it('personalizes recipient name per email and falls back to email address', async () => {
    const d = definition('recipient_full_name');
    const { fake } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType }, { bodyTemplate: `{${d.name}}` });
    expect(render({ name: 'Recipient One', email: 'one@example.test' })[d.name]).toBe('Recipient One');
    expect(render({ email: 'two@example.test' })[d.name]).toBe('two@example.test');
  });
  it('resolves the actor by organization and user ID', async () => {
    const d = definition('actor_full_name');
    const { fake, sqlQueries } = fixture([d], new Map([[users, [{ id: userId, organizationId: org, fullName: 'Actor Name' }]]]));
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType, actorId: userId }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'example@example.test' })[d.name]).toBe('Actor Name');
    expect(sqlQueries[1].params).toContain(org);
    expect(sqlQueries[1].params).toContain(userId);
  });
  it('does not fetch records when only inactive tokens are referenced', async () => {
    const d = definition('lesson_form_title', false);
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType, entityId }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'example@example.test' })[d.name]).toBe('Not available');
    expect(sqlQueries).toHaveLength(1);
  });
});

describe('Registry and email rule safety', () => {
  it('keeps built-in-only emails and rules independent of the custom registry', async () => {
    const database = { select: vi.fn(() => { throw new Error('Registry unavailable'); }) } as unknown as typeof db;
    await expect(validateCustomRuleTemplate(database, org, eventType, { bodyTemplate: 'Dear {recipient_name}' })).resolves.toBeUndefined();
    const render = await prepareCustomPlaceholderValues(database, org, { eventType }, { bodyTemplate: 'Dear {recipient_name}' });
    expect(render({ email: 'example@example.test' })).toEqual({});
    expect(database.select).not.toHaveBeenCalled();
  });
  it('accepts absent registry and valid data but reports corrupted settings', () => {
    expect(readPlaceholderRegistry({ unrelated: 'preserve' })).toEqual([]);
    expect(readPlaceholderRegistry({ emailPlaceholders: [definition()] })).toHaveLength(1);
    expect(() => readPlaceholderRegistry({ emailPlaceholders: [{ active: 'true' }] })).toThrow('invalid');
  });
  it('scopes registry reads to requesting organization', async () => {
    const { fake, sqlQueries } = fixture([definition()]);
    expect(await listPlaceholderDefinitions(fake, otherOrg)).toEqual([]);
    expect(sqlQueries[0].params).toContain(otherOrg);
  });
  it('recognizes custom references with both brace styles in subject or body', () => {
    const name = definition().name;
    expect(ruleReferencesPlaceholder({ recipientConfig: { subjectTemplate: `Hello {{ ${name.toUpperCase()} }}` } }, name)).toBe(true);
    expect(ruleReferencesPlaceholder({ recipientConfig: { bodyTemplate: `{${name}}` } }, name)).toBe(true);
    expect(ruleReferencesPlaceholder({ recipientConfig: { bodyTemplate: `{${name}_other}` } }, name)).toBe(false);
  });
  it('permits inactive compatible references without permitting them in other modules', () => {
    const d = definition('lesson_form_title', false);
    expect(compatiblePlaceholderNames([d], eventType)).toEqual([d.name]);
    expect(compatiblePlaceholderNames([d], 'audit.audit_plan.create')).toEqual([]);
    expect(unknownEmailTemplateFields(`{${d.name}}`, [d.name])).toEqual([]);
    expect(unknownEmailTemplateFields('{recipient_name}')).toEqual([]);
  });
  it('rejects unknown and cross-workspace tokens when saving rules', async () => {
    const d = definition();
    const { fake } = fixture([d]);
    await expect(validateCustomRuleTemplate(fake, org, eventType, { bodyTemplate: `{${d.name}}` })).resolves.toBeUndefined();
    await expect(validateCustomRuleTemplate(fake, org, 'audit.audit_plan.create', { bodyTemplate: `{${d.name}}` })).rejects.toThrow('incompatible');
    await expect(validateCustomRuleTemplate(fake, org, eventType, { bodyTemplate: '{unknown}' })).rejects.toThrow('unknown');
  });
  it('import equivalence excludes active status, ID and server timestamps', () => {
    const d = definition();
    expect(definitionInput(d)).toBe(definitionInput({ ...d, id: 'other', active: false, updatedAt: '2026-10-13T00:00:00Z' }));
  });
  it('registry updates use a JSON merge rather than replacing unrelated settings', () => {
    const query = db.update(organizationSettings).set({
      branding: registryBrandingUpdate([definition()]),
    }).where(and(eq(organizationSettings.organizationId, org))).toSQL();
    expect(query.params).toContain(org);
    expect(query.sql).toContain('|| jsonb_build_object');
    expect(query.sql).toContain("'emailPlaceholders'");
    expect(query.params).toContain(JSON.stringify([definition()]));
  });
});

describe('Generic app_link placeholder', () => {
  const url = 'https://qms.example.test/app/review?source=email&record=42';
  it('resolves the organization URL for unrelated event types and queues it as a clickable link', async () => {
    const { fake } = fixture([], new Map([[organizationSettings, [{
      organizationId: org, branding: { emailAppLink: url, emailPlaceholders: [] },
    }]]]));
    const queued: any[] = [];
    (fake as any).insert = () => ({ values: async (rows: any[]) => queued.push(...rows) });
    for (const eventType of ['lessons.lesson_form.submit', 'audit.audit_plan.create', 'qaqc.monthly_report.approved_final']) {
      const values = await prepareCustomPlaceholderValues(fake, org, { eventType }, { bodyTemplate: '{app_link}' });
      expect(values({ email: 'person@example.test' }).app_link).toBe(url);
    }
    await enqueueEmail(fake, {
      organizationId: org, recipientIds: [], recipients: [{ email: 'person@example.test' }],
      subject: 'Review', text: 'Default',
      ruleTemplate: { bodyTemplate: 'Open {app_link}', bodyRichText: null },
      context: { app: 'audit', eventType: 'audit.audit_plan.create' },
    });
    expect(queued[0].bodyText).toBe(`Open ${url}`);
    expect(queued[0].bodyHtml).toContain(`<a href="${url.replaceAll('&', '&amp;')}"`);
  });
  it('keeps app_link unavailable until an organization URL is saved', async () => {
    const { fake } = fixture([]);
    await expect(getOrganizationEmailAppLink(fake, org)).resolves.toBeNull();
    await expect(validateAppLinkReference(fake, org, { bodyTemplate: 'Open {app_link}' }))
      .rejects.toThrow('Configure the app_link URL');
    await expect(validateAppLinkReference(fake, org, { bodyTemplate: 'No link used' })).resolves.toBeUndefined();
  });
});

describe('Lessons approval date placeholder', () => {
  const approvalDate = (active = true): PlaceholderDefinition => ({
    ...definition('lesson_form_approved_at', active), format: 'datetime',
  });
  const approvedAt = new Date('2026-10-12T13:30:00Z');
  it('offers a timestamp source with date-only and date-time previews, scoped to Lessons form events', () => {
    const source = findSource('lessons', 'lesson_form_approved_at')!;
    const d = approvalDate();
    expect(source.fieldLabel).toBe('Approval date and time');
    expect(source.type).toBe('timestamp');
    expect(sourcesForWorkspace('lessons')).toContain(source);
    expect(sampleValue(source, 'datetime')).toBe('14/03/2025 09:30');
    expect(sampleValue(source, 'date_dmy')).toBe('14/03/2025');
    expect(d.name).toBe('lessons_lesson_form_approved_at');
    expect(definitionMatchesEvent(d, 'lessons.lesson_form.approve')).toBe(true);
    expect(definitionMatchesEvent(d, 'lessons.user_profile.update')).toBe(false);
    for (const workspace of ['audit', 'qaqc', 'docgov'] as const) {
      expect(findSource(workspace, 'lesson_form_approved_at')).toBeUndefined();
    }
  });
  it('loads the recorded approval timestamp with organization scope and supports date-only formatting', async () => {
    for (const format of ['datetime', 'date_dmy'] as const) {
      const d = { ...approvalDate(), format };
      const { fake, sqlQueries } = fixture([d], new Map<any, any[]>([
        [lessonLearnedForms, [{ id: entityId, organizationId: org, reviewedAt: approvedAt, reviewDecision: 'approve' }]],
      ]));
      const render = await prepareCustomPlaceholderValues(fake, org, {
        eventType: 'lessons.lesson_form.approve', entityId,
      }, { bodyTemplate: `{${d.name}}` });
      expect(render({ email: 'recipient@example.test' })[d.name]).toBe(format === 'datetime' ? '12/10/2026 13:30' : '12/10/2026');
      expect(sqlQueries[1].params).toContain(org);
      expect(sqlQueries[1].params).toContain(entityId);
    }
  });
  it('uses a complete trusted approval snapshot without querying the form', async () => {
    const d = approvalDate();
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: 'lessons.lesson_form.approve', entityId,
      record: { id: entityId, organizationId: org, reviewedAt: approvedAt.toISOString(), reviewDecision: 'approve' },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('12/10/2026 13:30');
    expect(sqlQueries).toHaveLength(1);
  });
  it('loads omitted approval fields from a partial snapshot', async () => {
    const d = approvalDate();
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, reviewedAt: approvedAt, reviewDecision: 'approve' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: 'lessons.lesson_form.approve', entityId,
      record: { id: entityId, organizationId: org, title: 'Partial record' },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('12/10/2026 13:30');
  });
  it.each([
    { reviewedAt: approvedAt, reviewDecision: 'send_back' },
    { reviewedAt: null, reviewDecision: null },
    { reviewedAt: null, reviewDecision: 'approve' },
  ])('uses fallback instead of reporting an approval for $reviewDecision / $reviewedAt', async (review) => {
    const d = { ...approvalDate(), fallback: 'Not yet approved' };
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org, ...review },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not yet approved');
    expect(sqlQueries).toHaveLength(1);
  });
  it('preserves an explicit null approval time when retrieving an omitted decision', async () => {
    const d = approvalDate();
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, reviewedAt: approvedAt, reviewDecision: 'approve' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org, reviewedAt: null },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
  });
  it('does not use a foreign organization approval record or snapshot', async () => {
    const d = approvalDate();
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: otherOrg, reviewedAt: approvedAt, reviewDecision: 'approve' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId,
      record: { id: entityId, organizationId: otherOrg, reviewedAt: approvedAt, reviewDecision: 'approve' },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
  });
  it('does not retrieve approval details for an inactive placeholder', async () => {
    const d = approvalDate(false);
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
    expect(sqlQueries).toHaveLength(1);
  });
});

describe('Lessons decision-specific remarks placeholders', () => {
  const approvalKey = 'lesson_form_approval_remarks';
  const sendBackKey = 'lesson_form_send_back_remarks';
  it('treats legacy Reject and Send back as the same selected Lessons event, without including approvals', () => {
    for (const selectedEvent of ['lessons.lesson_form.reject', 'lessons.lesson_form.send_back']) {
      const d = { ...definition(sendBackKey), applicability: 'selected' as const, eventIds: [selectedEvent] };
      expect(definitionMatchesEvent(d, 'lessons.lesson_form.reject')).toBe(true);
      expect(definitionMatchesEvent(d, 'lessons.lesson_form.send_back')).toBe(true);
      expect(definitionMatchesEvent(d, 'lessons.lesson_form.approve')).toBe(false);
      expect(definitionMatchesEvent(d, 'audit.audit_schedule.send_back')).toBe(false);
    }
  });
  it('offers separate text sources with generated tokens only in Lessons form events', () => {
    for (const [key, label] of [[approvalKey, 'Approval remarks'], [sendBackKey, 'Send-back remarks']]) {
      const source = findSource('lessons', key)!;
      const d = definition(key);
      expect(source.fieldLabel).toBe(label);
      expect(source.type).toBe('text');
      expect(sourcesForWorkspace('lessons')).toContain(source);
      expect(d.name).toBe(`lessons_${key}`);
      expect(definitionMatchesEvent(d, 'lessons.lesson_form.approve')).toBe(true);
      expect(definitionMatchesEvent(d, 'lessons.lesson_form.send_back')).toBe(true);
      expect(definitionMatchesEvent(d, 'lessons.user_profile.update')).toBe(false);
      for (const workspace of ['audit', 'qaqc', 'docgov'] as const) {
        expect(findSource(workspace, key)).toBeUndefined();
      }
    }
  });
  it.each(['approve', 'send_back'])('resolves only the %s remarks from a tenant-scoped form', async (decision) => {
    const approval = definition(approvalKey);
    const sendBack = definition(sendBackKey);
    const review = definition('lesson_form_review_comments');
    const comments = 'First line\nSecond line with <literal text>';
    const { fake, sqlQueries } = fixture([approval, sendBack, review], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, reviewDecision: decision, reviewComments: comments }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType: `lessons.lesson_form.${decision}`, entityId,
    }, { bodyTemplate: `{${approval.name}} {${sendBack.name}} {${review.name}}` });
    const values = render({ email: 'recipient@example.test' });
    expect(values[approval.name]).toBe(decision === 'approve' ? comments : 'Not available');
    expect(values[sendBack.name]).toBe(decision === 'send_back' ? comments : 'Not available');
    expect(values[review.name]).toBe(comments);
    expect(sqlQueries[1].params).toContain(org);
    expect(sqlQueries[1].params).toContain(entityId);
  });
  it.each([approvalKey, sendBackKey])('uses complete snapshots without extra queries for %s', async (key) => {
    const d = definition(key);
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: {
        id: entityId, organizationId: org, reviewDecision: key === approvalKey ? 'approve' : 'send_back',
        reviewComments: 'Snapshot remarks',
      },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Snapshot remarks');
    expect(sqlQueries).toHaveLength(1);
  });
  it.each([approvalKey, sendBackKey])('loads omitted decision and remarks from a partial snapshot for %s', async (key) => {
    const d = definition(key);
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{
        id: entityId, organizationId: org, reviewDecision: key === approvalKey ? 'approve' : 'send_back',
        reviewComments: 'Saved remarks',
      }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Saved remarks');
  });
  it.each([null, ''])('uses the configured fallback for empty remarks (%s)', async (comments) => {
    const d = { ...definition(approvalKey), fallback: 'No remarks provided' };
    const { fake } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: {
        id: entityId, organizationId: org, reviewDecision: 'approve', reviewComments: comments,
      },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('No remarks provided');
  });
  it('preserves an explicit null comment when loading an omitted decision', async () => {
    const d = definition(approvalKey);
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, reviewDecision: 'approve', reviewComments: 'Later remarks' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org, reviewComments: null },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
  });
  it('does not expose remarks from another organization', async () => {
    const d = definition(sendBackKey);
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: otherOrg, reviewDecision: 'send_back', reviewComments: 'Foreign remarks' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId,
      record: { id: entityId, organizationId: otherOrg, reviewDecision: 'send_back', reviewComments: 'Foreign snapshot' },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
  });
  it('does not query review details for inactive placeholders', async () => {
    const d = definition(sendBackKey, false);
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
    expect(sqlQueries).toHaveLength(1);
  });
});

describe('Lessons assigned approver placeholder', () => {
  it('is selectable and previewable only for Lessons form events', () => {
    const source = findSource('lessons', 'approver_full_name')!;
    const d = definition('approver_full_name');
    expect(source.fieldLabel).toBe('Approver full name');
    expect(sourcesForWorkspace('lessons')).toContain(source);
    expect(sampleValue(source, 'plain')).toBe('Sample Approver');
    expect(d.name).toBe('lessons_approver_full_name');
    for (const workspace of ['audit', 'qaqc', 'docgov'] as const) {
      expect(findSource(workspace, 'approver_full_name')).toBeUndefined();
    }
    expect(definitionMatchesEvent(d, eventType)).toBe(true);
    expect(definitionMatchesEvent(d, 'lessons.lesson_form.approve')).toBe(true);
    expect(definitionMatchesEvent(d, 'lessons.lesson_form.transfer')).toBe(true);
    expect(definitionMatchesEvent(d, 'lessons.user_profile.update')).toBe(false);
    expect(definitionMatchesEvent(d, 'audit.audit_schedule.approve')).toBe(false);
  });
  it('loads the assigned approver, not the actor or recipient, with organization-scoped lookups', async () => {
    const d = definition('approver_full_name');
    const { fake, sqlQueries } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, approverId: userId }]],
      [users, [{ id: userId, organizationId: org, fullName: 'Assigned Approver' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType, entityId, actorId: '55555555-5555-4555-8555-555555555555' }, { bodyTemplate: `{${d.name}}` });
    expect(render({ name: 'Different Recipient', email: 'recipient@example.test' })[d.name]).toBe('Assigned Approver');
    expect(sqlQueries[1].params).toContain(org);
    expect(sqlQueries[1].params).toContain(entityId);
    expect(sqlQueries[2].params).toContain(org);
    expect(sqlQueries[2].params).toContain(userId);
  });
  it('uses the assigned identity from a trusted event snapshot without reloading the form', async () => {
    const d = definition('approver_full_name');
    const { fake, sqlQueries } = fixture([d], new Map<any, any[]>([
      [users, [{ id: userId, organizationId: org, fullName: 'Snapshot Approver' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org, approverId: userId },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Snapshot Approver');
    expect(sqlQueries).toHaveLength(2);
  });
  it('retrieves an omitted assignment when the event snapshot is partial', async () => {
    const d = definition('approver_full_name');
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, approverId: userId }]],
      [users, [{ id: userId, organizationId: org, fullName: 'Assigned Approver' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: org, title: 'Partial record' },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Assigned Approver');
  });
  it('keeps an explicit unassigned snapshot unassigned and uses its configured fallback', async () => {
    const d = { ...definition('approver_full_name'), fallback: 'No approver assigned' };
    const { fake, sqlQueries } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, approverId: userId }]],
      [users, [{ id: userId, organizationId: org, fullName: 'Later assignment' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, actorId: userId, record: { id: entityId, organizationId: org, approverId: null },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ name: 'Recipient', email: 'recipient@example.test' })[d.name]).toBe('No approver assigned');
    expect(sqlQueries).toHaveLength(1);
  });
  it('does not expose a foreign-organization user name or trust a foreign snapshot', async () => {
    const d = definition('approver_full_name');
    const { fake } = fixture([d], new Map<any, any[]>([
      [lessonLearnedForms, [{ id: entityId, organizationId: org, approverId: userId }]],
      [users, [{ id: userId, organizationId: otherOrg, fullName: 'Foreign Approver' }]],
    ]));
    const render = await prepareCustomPlaceholderValues(fake, org, {
      eventType, entityId, record: { id: entityId, organizationId: otherOrg, approverId: userId },
    }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Not available');
  });
  it('uses fallback for inactive definitions without querying assignment or users', async () => {
    const d = { ...definition('approver_full_name', false), fallback: 'Review pending' };
    const { fake, sqlQueries } = fixture([d]);
    const render = await prepareCustomPlaceholderValues(fake, org, { eventType, entityId }, { bodyTemplate: `{${d.name}}` });
    expect(render({ email: 'recipient@example.test' })[d.name]).toBe('Review pending');
    expect(sqlQueries).toHaveLength(1);
  });
});
