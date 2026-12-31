import React from 'react';
import { SourceChip, SOURCE_TYPES_REGISTRY } from './chips';

export const SOURCE_CONFIG = SOURCE_TYPES_REGISTRY;

export function renderSourceBadge(sourceType?: string, sourceId?: string | null) {
  const links: Record<string, string> = {
    Invoice: '/finance/invoices',
    InvoicePayment: '/finance/invoices',
    Bill: '/finance/bills',
    BillPayment: '/finance/bills',
    Expense: '/finance/expenses',
    Advance: '/finance/advances',
    AdvanceApplication: '/finance/advances',
    BankTransfer: '/finance/bank-accounts',
    CreditNote: '/finance/credit-notes',
    SupplierCredit: '/finance/supplier-credits',
    SupplierRefund: '/finance/supplier-credits',
    Payroll: '/payroll/runs',
    PayrollPayment: '/payroll/runs',
    PayrollProvision: '/payroll/service',
    EmployeeSettlement: '/payroll/service',
    CustomerRefund: '/finance/credit-notes?tab=refunds',
  };

  const link = sourceType ? links[sourceType] : undefined;

  return <SourceChip type={sourceType} link={link} />;
}

