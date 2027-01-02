import type { AttendanceChange, GosiRates, GosiType, LeaveBalance, LeavingReason, LeaveType, PayRules } from '@mercon/shared-types';
import { api } from '@/lib/api';

export type PayrollStatus = 'Draft' | 'Approved' | 'Paid';
export interface PayPackageFields {
  base_salary: number;
  housing_allowance: number;
  transport_allowance: number;
  food_allowance: number;
  other_allowance: number;
  fixed_deduction: number;
}
export interface EmployeeSalary extends PayPackageFields {
  id: string;
  allowances: number;
  monthly_total: number;
  effective_from: string;
  effective_to: string | null;
  notes: string | null;
}
export interface SalaryTemplate extends PayPackageFields { id: string; name: string }
export interface EmployeeInput {
  full_name: string;
  full_name_ar: string | null;
  phone: string | null;
  email: string | null;
  job_title: string | null;
  department: string | null;
  nationality: string | null;
  joining_date: string | null;
  leaving_date: string | null;
  gosi_type: GosiType;
  id_number: string | null;
  id_expiry: string | null;
  passport_number: string | null;
  passport_expiry: string | null;
  pay_method: 'Bank' | 'Cash';
  bank_name: string | null;
  iban: string | null;
  notes: string | null;
}
export interface Employee extends EmployeeInput {
  id: string;
  ref_id: string | null;
  name: string;
  driver_id: string | null;
  driver_ref: string | null;
  driver_removed: boolean;
  photo: string | null;
  has_left: boolean;
  files: { id: string; name: string; file_url: string; added: string }[];
  salary: EmployeeSalary | null;
  next_salary: EmployeeSalary | null;
  salaries: EmployeeSalary[];
}
export interface EmployeeList {
  employees: Employee[];
  drivers_to_add: { id: string; ref_id: string | null; name: string }[];
  today: string;
}

export type PayrollAccountKey = 'salaryExpenseAccountId' | 'driverExpenseAccountId' | 'salaryPayableAccountId' | 'gosiExpenseAccountId' | 'gosiPayableAccountId' | 'deductionAccountId'
  | 'serviceExpenseAccountId' | 'serviceProvisionAccountId' | 'leaveProvisionAccountId';
export type PayrollSettings = Record<PayrollAccountKey, string | null> & {
  gosi_rates: GosiRates;
  gosi_wage_cap: number;
  day_basis: '30' | 'calendar';
  hours_per_day: number;
  overtime_percent: number;
  /** 0 = the last day of the month. */
  pay_day: number;
  /** Weekly days off, 0 = Sunday. */
  weekly_off: number[];
  ready: boolean;
};

export interface PayrollRunRow {
  id: string; ref_id: string; month: string; status: PayrollStatus; people: number; pay_day: string;
  gross: number; net: number; cost: number; gosi: number; paid: number; unpaid_people: number;
}
export interface PayrollItemInput {
  included?: boolean; overtime_hours?: number; bonus?: number; absent_days?: number; other_deduction?: number; advance_recovery?: number; note?: string | null;
}
export interface PayrollItem extends PayPackageFields {
  id: string; employee_id: string; name: string; ref_id: string | null; job_title: string | null; department: string | null; photo: string | null; is_driver: boolean;
  pay_method: 'Bank' | 'Cash'; has_iban: boolean; included: boolean; note: string | null; open_advances: number; payment_id: string | null;
  overtime_hours: number; bonus: number; absent_days: number; other_deduction: number; charge_deduction: number; advance_recovery: number; days_paid: number; leave_days: number; planned_recovery: number;
  /** What charge_deduction is made of. */
  charges: { id: string; reason: string; amount: number }[]; days_off_worked: number;
  driver_id: string | null;
  /** Earned on trips in the month; paid in Driver pay, not part of net. */
  trip_pay: { trips: number; earned: number; paid: number; owed: number } | null;
  overtime_amount: number; absence_amount: number; gosi_employee: number; gosi_employer: number; gross: number; net: number;
}
export interface PayrollPayment {
  id: string; kind: 'Salary' | 'GOSI'; amount: number; paid_date: string; people: number; reference: string | null; account: string | null; journal_entry_id: string | null; undone: boolean;
}
export interface PayrollRunDetail {
  id: string; ref_id: string; month: string; month_end: string; status: PayrollStatus; approved_at: string | null;
  entry: { id: string; ref_id: string } | null;
  items: PayrollItem[];
  payments: PayrollPayment[];
  has_trip_pay: boolean;
  other_trip_pay: { drivers: number; earned: number; owed: number };
  missing: { employee_id: string; name: string; has_salary: boolean }[];
  salary_expenses: { count: number; amount: number };
  period_open: boolean;
  accounts_ready: boolean;
  rules: PayRules;
}
export interface PayslipRow {
  id: string; run_id: string; month: string; employee_id: string; name: string; ref_id: string | null; job_title: string | null; photo: string | null; is_driver: boolean;
  base_salary: number; allowances: number; extra: number; taken_off: number; gross: number; net: number; paid_date: string | null;
}

interface PersonRow { employee_id: string; name: string; ref_id: string | null; job_title: string | null; photo: string | null; is_driver: boolean }
export interface Leave { id: string; employee_id: string; type: LeaveType; start_date: string; end_date: string; days: number; pay_percent: number; note: string | null }
export interface LeaveInput { type: LeaveType; start_date: string; end_date: string; pay_percent: number; note: string | null }
export interface LeaveTerms { annual_leave_days: number | null; leave_opening_days: number | null; leave_opening_date: string | null; own_days_off: boolean; weekly_off: number[] }
export interface LeavePerson extends PersonRow, Omit<LeaveTerms, 'weekly_off'> {
  department: string | null; joining_date: string | null; leaving_date: string | null;
  leaves: Leave[]; balance: (LeaveBalance & { opening: boolean }) | null; sick_days_this_year: number; sick_pay_percent: number;
  /** Weekly days off that count for them: their own, or the company's. */
  days_off: number[];
  trips: { day: string; ref: string | null; started: boolean }[];
  /** Days off this month marked as worked. */
  off_worked: string[];
  /** This month's days without pay. `amount` is null without a salary. */
  pay: { days: number; typed_days: number; amount: number | null } | null;
}
export interface LeaveOverview { today: string; month: string; approved_months: string[]; run: { id: string; status: PayrollStatus } | null; weekly_off: number[]; people: LeavePerson[] }

export interface LoanPlan { installment: number; start_month: string }
export interface Loan {
  id: string; ref_id: string | null; employee_id: string; name: string; job_title: string | null; photo: string | null; is_driver: boolean;
  date: string; memo: string | null; amount: number; remaining: number; paid_back: number; plan: LoanPlan | null; next_month: string | null; ends: string | null;
  history: { id: string; date: string; amount: number; from: string }[];
}
export interface LoanInput extends LoanPlan { employee_id: string; amount: number; date: string; payment_account_id: string; memo: string | null }

/** A fine or other cost taken from a salary, at once or a part each month. */
export interface Charge {
  id: string; employee_id: string; name: string; ref_id: string | null; job_title: string | null; photo: string | null; is_driver: boolean;
  reason: string; date: string; amount: number; taken: number; remaining: number; stopped: boolean; installment: number; start_month: string; next_month: string | null; ends: string | null;
  expense: { id: string; ref_id: string | null } | null; history: { id: string; amount: number; month: string | null }[];
}
export interface ChargeInput { employee_id: string; expense_id: string | null; reason: string; date: string; amount: number; installment: number; start_month: string }

export interface ServicePerson extends PersonRow {
  joining_date: string | null; leaving_date: string | null; has_left: boolean; wage: number | null; years: number | null;
  service_amount: number; leave_left: number; leave_opening: boolean; leave_amount: number; owes: number;
}
export interface Settlement {
  id: string; employee_id: string; name: string; ref_id: string | null; job_title: string | null; photo: string | null; last_day: string; reason: LeavingReason; years: number; monthly_wage: number;
  service_amount: number; leave_days: number; leave_amount: number; other_amount: number; deduction_amount: number; loan_amount: number; total: number;
  note: string | null; status: 'Approved' | 'Paid'; paid_date: string | null; journal_entry_id: string | null; payment_entry_id: string | null;
}
export interface ServiceOverview {
  today: string; accounts_ready: boolean; held: { service: number; leave: number }; last_booked: { id: string; ref_id: string; date: string } | null;
  people: ServicePerson[]; settlements: Settlement[];
}
export interface SettlementFigures { joined: string; wage: number; years: number; full: number; share: number; amount: number; leave_left: number; leave_opening: boolean; owes: number; /** Open fines and charges. */ charges: number }
export interface SettlementInput { last_day: string; reason: LeavingReason; service_amount: number; leave_days: number; other_amount: number; deduction_amount: number; loan_amount: number; note: string | null }

export interface ReportRow extends PersonRow, PayPackageFields {
  month: string; run_id: string; item_id: string; department: string | null; nationality: string | null; id_number: string | null; pay_method: 'Bank' | 'Cash'; bank_name: string | null; iban: string | null;
  paid: boolean; note: string | null; overtime_hours: number; bonus: number; absent_days: number; leave_days: number; other_deduction: number; charge_deduction: number; advance_recovery: number; days_paid: number;
  overtime_amount: number; absence_amount: number; gosi_employee: number; gosi_employer: number; gross: number; net: number;
}
export interface PayrollReport { from: string; to: string; rows: ReportRow[]; owed: { salaries: number; gosi: number; settlements: number; loans: number } }

const data = <T,>(p: Promise<{ data: { data: T } }>): Promise<T> => p.then((r) => r.data.data);

export const payrollService = {
  employees: () => data<EmployeeList>(api.get('/payroll/employees')),
  createEmployee: (b: EmployeeInput) => data<Employee>(api.post('/payroll/employees', b)),
  updateEmployee: (id: string, b: EmployeeInput) => data<Employee>(api.put(`/payroll/employees/${id}`, b)),
  deleteEmployee: (id: string) => data<null>(api.delete(`/payroll/employees/${id}`)),
  addDrivers: (driver_ids: string[]) => data<{ added: number }>(api.post('/payroll/employees/from-drivers', { driver_ids })),
  addFile: (id: string, file: File) => {
    const form = new FormData();
    form.append('name', file.name);
    form.append('file', file);
    return data<Employee>(api.post(`/payroll/employees/${id}/files`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 }));
  },
  deleteFile: (id: string, fileId: string) => data<Employee>(api.delete(`/payroll/employees/${id}/files/${fileId}`)),

  addSalary: (id: string, b: PayPackageFields & { effective_from: string }) => data<Employee>(api.post(`/payroll/employees/${id}/salaries`, b)),
  updateSalary: (id: string, salaryId: string, b: PayPackageFields) => data<Employee>(api.patch(`/payroll/employees/${id}/salaries/${salaryId}`, b)),
  deleteSalary: (id: string, salaryId: string) => data<Employee>(api.delete(`/payroll/employees/${id}/salaries/${salaryId}`)),
  bulkSalary: (b: PayPackageFields & { employee_ids: string[]; effective_from: string }) => data<{ saved: number }>(api.post('/payroll/salaries/bulk', b)),
  templates: () => data<SalaryTemplate[]>(api.get('/payroll/templates')),
  saveTemplate: (id: string | null, b: PayPackageFields & { name: string }) => data<SalaryTemplate>(id ? api.put(`/payroll/templates/${id}`, b) : api.post('/payroll/templates', b)),
  deleteTemplate: (id: string) => data<null>(api.delete(`/payroll/templates/${id}`)),

  settings: () => data<PayrollSettings>(api.get('/payroll/settings')),
  saveSettings: (b: Partial<PayrollSettings>) => data<PayrollSettings>(api.put('/payroll/settings', b)),
  setUpAccounts: () => data<{ done: { label: string; account: string; created: boolean }[]; settings: PayrollSettings }>(api.post('/payroll/settings/accounts')),

  runs: () => data<{ today: string; this_month: string; runs: PayrollRunRow[] }>(api.get('/payroll/runs')),
  startRun: (month: string) => data<{ id: string }>(api.post('/payroll/runs', { month })),
  run: (id: string) => data<PayrollRunDetail>(api.get(`/payroll/runs/${id}`)),
  refreshRun: (id: string) => data<PayrollRunDetail>(api.post(`/payroll/runs/${id}/refresh`)),
  editItem: (id: string, itemId: string, b: PayrollItemInput) => data<PayrollRunDetail>(api.patch(`/payroll/runs/${id}/items/${itemId}`, b)),
  approve: (id: string, net: number) => data<PayrollRunDetail>(api.post(`/payroll/runs/${id}/approve`, { net })),
  reopen: (id: string) => data<PayrollRunDetail>(api.post(`/payroll/runs/${id}/reopen`)),
  deleteRun: (id: string) => data<null>(api.delete(`/payroll/runs/${id}`)),
  pay: (id: string, b: { kind: 'Salary' | 'GOSI'; item_ids?: string[]; payment_account_id: string; paid_date: string; reference: string | null }) => data<PayrollRunDetail>(api.post(`/payroll/runs/${id}/pay`, b)),
  undoPayment: (id: string) => data<PayrollRunDetail>(api.post(`/payroll/payments/${id}/undo`)),

  leave: (month: string) => data<LeaveOverview>(api.get('/payroll/leave', { params: { month } })),
  saveLeave: (employeeId: string, id: string | null, b: LeaveInput) => data<{ id: string }>(id ? api.put(`/payroll/employees/${employeeId}/leaves/${id}`, b) : api.post(`/payroll/employees/${employeeId}/leaves`, b)),
  deleteLeave: (employeeId: string, id: string) => data<null>(api.delete(`/payroll/employees/${employeeId}/leaves/${id}`)),
  markDays: (changes: AttendanceChange[]) => data<{ people: number; undo: AttendanceChange[] }>(api.post('/payroll/attendance', { changes })),
  saveLeaveTerms: (employeeId: string, b: LeaveTerms) => data<null>(api.put(`/payroll/employees/${employeeId}/leave-terms`, b)),

  loans: () => data<{ today: string; account_ready: boolean; loans: Loan[] }>(api.get('/payroll/loans')),
  giveLoan: (b: LoanInput) => data<{ id: string }>(api.post('/payroll/loans', b)),
  saveLoanPlan: (id: string, plan: LoanPlan | null) => data<null>(api.put(`/payroll/loans/${id}/plan`, { plan })),
  driverSalaries: (month: string) => data<{ run: { id: string; status: PayrollStatus } | null; drivers: { driver_id: string; net: number; paid: boolean }[] }>(api.get('/payroll/driver-salaries', { params: { month } })),
  charges: () => data<{ today: string; next_pay: string; charges: Charge[] }>(api.get('/payroll/charges')),
  expenseCharge: (expenseId: string) => data<{ charge: Charge | null; suggested_employee_id: string | null; next_pay: string }>(api.get(`/payroll/expenses/${expenseId}/charge`)),
  addCharge: (b: ChargeInput) => data<{ id: string }>(api.post('/payroll/charges', b)),
  changeCharge: (id: string, b: Pick<ChargeInput, 'reason' | 'installment' | 'start_month'>) => data<null>(api.put(`/payroll/charges/${id}`, b)),
  stopCharge: (id: string) => data<{ removed: boolean }>(api.delete(`/payroll/charges/${id}`)),
  cancelLoan: (id: string) => data<null>(api.delete(`/payroll/loans/${id}`)),

  service: () => data<ServiceOverview>(api.get('/payroll/service')),
  bookProvision: (month: string) => data<{ id: string; ref_id: string; amount: number }>(api.post('/payroll/service/provision', { month })),
  settlementFigures: (employeeId: string, last_day: string, reason: LeavingReason) => data<SettlementFigures>(api.get(`/payroll/employees/${employeeId}/settlement`, { params: { last_day, reason } })),
  settle: (employeeId: string, b: SettlementInput) => data<{ id: string }>(api.post(`/payroll/employees/${employeeId}/settlement`, b)),
  paySettlement: (id: string, b: { payment_account_id: string; paid_date: string; reference: string | null }) => data<null>(api.post(`/payroll/settlements/${id}/pay`, b)),
  undoSettlement: (id: string) => data<{ undone: 'payment' | 'settlement' }>(api.post(`/payroll/settlements/${id}/undo`)),

  report: (from: string, to: string) => data<PayrollReport>(api.get('/payroll/reports', { params: { from, to } })),

  payslips: (q: { month?: string; employee_id?: string }) => data<{ months: string[]; slips: PayslipRow[] }>(api.get('/payroll/payslips', { params: q })),
  payslipPdf: async (runId: string, itemIds?: string[]): Promise<Blob> => {
    const res = await api.get(`/payroll/runs/${runId}/payslips.pdf`, { params: itemIds ? { items: itemIds.join(',') } : {}, responseType: 'blob', timeout: 60_000 });
    return new Blob([res.data as BlobPart], { type: 'application/pdf' });
  },
};
