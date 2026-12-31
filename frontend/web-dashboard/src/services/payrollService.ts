import type { GosiRates, GosiType, PayRules } from '@mercon/shared-types';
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

export type PayrollAccountKey = 'salaryExpenseAccountId' | 'driverExpenseAccountId' | 'salaryPayableAccountId' | 'gosiExpenseAccountId' | 'gosiPayableAccountId' | 'deductionAccountId';
export type PayrollSettings = Record<PayrollAccountKey, string | null> & {
  gosi_rates: GosiRates;
  gosi_wage_cap: number;
  day_basis: '30' | 'calendar';
  hours_per_day: number;
  overtime_percent: number;
  /** 0 = the last day of the month. */
  pay_day: number;
  ready: boolean;
};

export interface PayrollRunRow {
  id: string; ref_id: string; month: string; status: PayrollStatus; people: number; pay_day: string;
  gross: number; net: number; cost: number; paid: number; unpaid_people: number;
}
export interface PayrollItemInput {
  included?: boolean; overtime_hours?: number; bonus?: number; absent_days?: number; other_deduction?: number; advance_recovery?: number; note?: string | null;
}
export interface PayrollItem extends PayPackageFields {
  id: string; employee_id: string; name: string; ref_id: string | null; job_title: string | null; department: string | null; is_driver: boolean;
  pay_method: 'Bank' | 'Cash'; has_iban: boolean; included: boolean; note: string | null; open_advances: number; payment_id: string | null;
  overtime_hours: number; bonus: number; absent_days: number; other_deduction: number; advance_recovery: number; days_paid: number;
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
  missing: { employee_id: string; name: string; has_salary: boolean }[];
  salary_expenses: { count: number; amount: number };
  period_open: boolean;
  accounts_ready: boolean;
  rules: PayRules;
}
export interface PayslipRow {
  id: string; run_id: string; month: string; employee_id: string; name: string; ref_id: string | null; job_title: string | null; gross: number; net: number; paid_date: string | null;
}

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

  payslips: (q: { month?: string; employee_id?: string }) => data<{ months: string[]; slips: PayslipRow[] }>(api.get('/payroll/payslips', { params: q })),
  payslipPdf: async (runId: string, itemIds?: string[]): Promise<Blob> => {
    const res = await api.get(`/payroll/runs/${runId}/payslips.pdf`, { params: itemIds ? { items: itemIds.join(',') } : {}, responseType: 'blob', timeout: 60_000 });
    return new Blob([res.data as BlobPart], { type: 'application/pdf' });
  },
};
