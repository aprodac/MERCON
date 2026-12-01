import { api, ApiResponse } from '@/lib/api';
import type { JobOrderRateUnit, JobOrderService } from '@/services/jobOrderService';
import type { AgreedPrice, AgreedRate, AgreedRatePayload } from '@mercon/shared-types';

/** Service catalogue for job orders: services → types → custom fields an order line answers. */

export type FieldType = 'text' | 'number' | 'select' | 'yesno' | 'date';

export interface CatalogueField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  unit?: string | null;
  required: boolean;
  /** Help line shown under the question on the order form. */
  hint?: string | null;
  /** false = internal: kept on the order, not printed on the invoice. Missing = printed. */
  on_invoice?: boolean;
}

export interface CatalogueType {
  id: string;
  serviceId: string;
  name: string;
  description: string | null;
  rate_unit: JobOrderRateUnit | null;
  planned_units: number | null;
  unit_price: number | null;
  unit_cost: number | null;
  fields: CatalogueField[];
  is_active: boolean;
  sort: number;
  /** Order lines made from it (it can't be deleted then, only switched off). */
  used_on: number;
  /** Asked with a customer: that customer's agreed rate in force (null = none), else absent. */
  agreed?: AgreedPrice | null;
}

export interface CatalogueService {
  id: string;
  name: string;
  description: string | null;
  kind: JobOrderService;
  own_allowed: boolean;
  partner_allowed: boolean;
  is_active: boolean;
  sort: number;
  types: CatalogueType[];
}

export interface ServicePayload {
  name: string;
  description?: string | null;
  kind: JobOrderService;
  own_allowed: boolean;
  partner_allowed: boolean;
  is_active?: boolean;
  sort?: number;
}

export interface TypePayload {
  name: string;
  description?: string | null;
  rate_unit?: JobOrderRateUnit | null;
  planned_units?: number | null;
  unit_price?: number | null;
  unit_cost?: number | null;
  fields: (Omit<CatalogueField, 'key'> & { key?: string })[];
  is_active?: boolean;
  sort?: number;
}

export const FIELD_TYPE_LABEL: Record<FieldType, string> = { text: 'Text', number: 'Number', select: 'Dropdown', yesno: 'Yes / no', date: 'Date' };

const data = <T,>(p: Promise<{ data: ApiResponse<T> }>) => p.then((r) => r.data.data);

export const serviceCatalogueService = {
  /** With `customerId`: each type carries that customer's agreed rate in force (`agreed`). */
  list: (all = false, customerId?: string | null) => data<CatalogueService[]>(api.get('/job-orders/catalogue', { params: { ...(all ? { all: 'true' } : {}), ...(customerId ? { customer_id: customerId } : {}) } })),
  rates: (params: { customer_id?: string; type_id?: string; search?: string; all?: boolean } = {}) =>
    api.get('/job-orders/rates', { params: { ...params, all: params.all ? 'true' : undefined } }).then((r) => r.data as { data: AgreedRate[]; today: string; summary: { in_force: number; customers: number; ending_soon: number } }),
  createRate: (p: AgreedRatePayload) => data<AgreedRate>(api.post('/job-orders/rates', p)),
  updateRate: (id: string, p: Partial<Omit<AgreedRatePayload, 'customer_id' | 'type_id'>>) => data<AgreedRate>(api.patch(`/job-orders/rates/${id}`, p)),
  deleteRate: (id: string) => api.delete(`/job-orders/rates/${id}`),
  starter: () => data<CatalogueService[]>(api.post('/job-orders/catalogue/starter')),
  createService: (p: ServicePayload) => data<CatalogueService[]>(api.post('/job-orders/catalogue/services', p)),
  updateService: (id: string, p: Partial<ServicePayload>) => data<CatalogueService[]>(api.patch(`/job-orders/catalogue/services/${id}`, p)),
  deleteService: (id: string) => data<CatalogueService[]>(api.delete(`/job-orders/catalogue/services/${id}`)),
  createType: (serviceId: string, p: TypePayload) => data<CatalogueService[]>(api.post(`/job-orders/catalogue/services/${serviceId}/types`, p)),
  updateType: (id: string, p: Partial<TypePayload>) => data<CatalogueService[]>(api.patch(`/job-orders/catalogue/types/${id}`, p)),
  deleteType: (id: string) => data<CatalogueService[]>(api.delete(`/job-orders/catalogue/types/${id}`)),
};
