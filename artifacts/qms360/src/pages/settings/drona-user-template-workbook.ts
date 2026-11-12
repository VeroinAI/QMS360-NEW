export const DRONA_USER_TEMPLATE_HEADERS = [
  "Email from Drona", "Role", "Access Scope", "Department / Project", "Designation",
] as const;
export const DRONA_USER_TEMPLATE_ROWS = 1000;
export const DRONA_USER_TEMPLATE_SCOPES = ["Organization-wide", "Selected projects", "Selected departments"] as const;
export const DRONA_USER_TEMPLATE_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export type DronaUserTemplateApplication = "audit" | "lessons" | "qaqc";
export type DronaUserTemplateOptions = {
  roles: Array<{ id: string; name: string }>;
  projects: Array<{ id: string; name: string; code: string }>;
  departments: Array<{ id: string; name: string; code: string }>;
};

/** A static dropdown template only: no account creation, role assignment or import. */
export async function buildDronaUserTemplate(template: ArrayBuffer, options: DronaUserTemplateOptions, application: DronaUserTemplateApplication = "audit") {
  const { applicationName, roleLabel, rangePrefix } = {
    audit: { applicationName: "QMS Audit", roleLabel: "Audit", rangePrefix: "DronaAudit" },
    lessons: { applicationName: "Lessons Learned", roleLabel: "Lessons Learned", rangePrefix: "DronaLessons" },
    qaqc: { applicationName: "QA/QC & Document Governance", roleLabel: "QA/QC", rangePrefix: "DronaQaqc" },
  }[application];
  const range = (suffix: string) => `${rangePrefix}${suffix}`;
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(template);
  const sheet = workbook.worksheets[0];
  if (!sheet || DRONA_USER_TEMPLATE_HEADERS.some((header, i) => sheet.getCell(1, i + 1).text !== header))
    throw new Error("The Drona user template has unexpected columns.");

  const bodyStyles = DRONA_USER_TEMPLATE_HEADERS.map((_, i) => ({ ...sheet.getCell(2, i + 1).style }));
  // Remove the supplied example email and instructional sample values.
  for (let row = 2; row <= Math.max(sheet.rowCount, DRONA_USER_TEMPLATE_ROWS + 1); row++)
    for (let col = 1; col <= 5; col++) sheet.getCell(row, col).value = null;
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: "A1", to: `E${DRONA_USER_TEMPLATE_ROWS + 1}` };
  sheet.getColumn(1).width = 38;
  sheet.getColumn(5).width = 28;
  const lists = workbook.addWorksheet("_DronaOptions", { state: "veryHidden" });
  const unique = (values: string[]) => [...new Set(values)].filter(value => value.trim() !== "")
    .sort((a, b) => a.localeCompare(b));
  const labels = (values: DronaUserTemplateOptions["projects"]) => unique(values.map(value =>
    `${value.name}${value.code ? ` (${value.code})` : ""}`));
  const choices = [
    { name: range("Roles"), values: unique(options.roles.map(role => role.name)) },
    { name: range("Scopes"), values: [...DRONA_USER_TEMPLATE_SCOPES] },
    { name: range("Projects"), values: labels(options.projects) },
    { name: range("Departments"), values: labels(options.departments) },
    { name: range("NoScope"), values: [] as string[] },
  ];
  choices.forEach((choice, col) => {
    if (choice.values.length > 1048575) throw new Error("Too many dropdown values for an Excel worksheet.");
    lists.getCell(1, col + 1).value = choice.name;
    choice.values.forEach((value, index) => { lists.getCell(index + 2, col + 1).value = value; });
    const letter = lists.getColumn(col + 1).letter;
    workbook.definedNames.add(`'_DronaOptions'!$${letter}$2:$${letter}$${Math.max(2, choice.values.length + 1)}`, choice.name);
  });
  const validation = (formula: string, title: string, message: string) => ({
    type: "list" as const, allowBlank: true, formulae: [formula],
    showErrorMessage: true, errorStyle: "stop" as const,
    errorTitle: "Select a listed value", error: message,
    showInputMessage: true, promptTitle: title, prompt: message,
  });
  for (let row = 2; row <= DRONA_USER_TEMPLATE_ROWS + 1; row++) {
    for (let col = 1; col <= 5; col++) {
      const cell = sheet.getCell(row, col);
      cell.style = { ...bodyStyles[col - 1], numFmt: "@" };
    }
    sheet.getCell(row, 2).dataValidation = validation(range("Roles"), `${roleLabel} role`,
      `Select an existing ${roleLabel} role. Download a fresh template after roles change.`);
    sheet.getCell(row, 3).dataValidation = validation(range("Scopes"), "Access Scope",
      "Select Organization-wide, Selected projects or Selected departments.");
    sheet.getCell(row, 4).dataValidation = validation(
      `INDIRECT(IF($C${row}="Selected projects","${range("Projects")}",IF($C${row}="Selected departments","${range("Departments")}","${range("NoScope")}")))`,
      "Department / Project", "Choose Access Scope first. Select one matching value; leave blank for Organization-wide.");
  }
  sheet.getCell("A1").note = "Enter the user's registered Drona email manually. No sample emails are prefilled.";
  sheet.getCell("B1").note = choices[0]!.values.length
    ? `Choose a role maintained in ${applicationName} → Settings → Roles & Permissions.`
    : `No ${roleLabel} roles are available. Create the roles and download a fresh template.`;
  sheet.getCell("C1").note = "Uses the same scope options as Assign workspace role.";
  sheet.getCell("D1").note = "Choose one project or department per row. Leave blank for Organization-wide. Clear and reselect this cell after changing Access Scope. Red highlighting indicates a value that no longer matches the scope.";
  sheet.getCell("E1").note = "Enter designation manually if needed, as in the supplied template.";
  // Native Excel validation cannot clear an existing value when another cell
  // changes. Flag stale scope selections (and pasted invalid choices) visibly.
  const invalidStyle = {
    fill: { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFCE8E6" } },
    font: { color: { argb: "FFB3261E" } },
  };
  sheet.addConditionalFormatting({ ref: `B2:B${DRONA_USER_TEMPLATE_ROWS + 1}`, rules: [{
    type: "expression", priority: 1, formulae: [`AND($B2<>"",COUNTIF(${range("Roles")},$B2)=0)`], style: invalidStyle,
  }] });
  sheet.addConditionalFormatting({ ref: `C2:C${DRONA_USER_TEMPLATE_ROWS + 1}`, rules: [{
    type: "expression", priority: 2, formulae: [`AND($C2<>"",COUNTIF(${range("Scopes")},$C2)=0)`], style: invalidStyle,
  }] });
  sheet.addConditionalFormatting({ ref: `D2:D${DRONA_USER_TEMPLATE_ROWS + 1}`, rules: [{
    type: "expression", priority: 3,
    formulae: [`AND($D2<>"",IF($C2="Selected projects",COUNTIF(${range("Projects")},$D2)=0,IF($C2="Selected departments",COUNTIF(${range("Departments")},$D2)=0,TRUE)))`],
    style: invalidStyle,
  }] });
  workbook.calcProperties.fullCalcOnLoad = true;
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
