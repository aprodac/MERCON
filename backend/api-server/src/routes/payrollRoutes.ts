import { Router } from 'express';
import * as c from '../controllers/payrollController';
import * as p from '../controllers/payrollPeopleController';
import { authenticateJWT } from '../middlewares/auth';
import { authorizeRoles, requireModuleEnabled } from '../middlewares/rbac';
import { upload } from '../middlewares/upload';

/** HR & Payroll. What people earn is for Admins only: no Operator access to anything here. */
const router = Router();
router.use(authenticateJWT, authorizeRoles('Admin'), requireModuleEnabled('payroll'));

router.get('/employees', c.listEmployees);
router.post('/employees', c.createEmployee);
router.post('/employees/from-drivers', c.addDrivers);
router.get('/employees/:id', c.getEmployee);
router.put('/employees/:id', c.updateEmployee);
router.delete('/employees/:id', c.deleteEmployee);
router.post('/employees/:id/files', upload.single('file'), c.addEmployeeFile);
router.delete('/employees/:id/files/:fileId', c.deleteEmployeeFile);
router.post('/employees/:id/salaries', c.addEmployeeSalary);
router.patch('/employees/:id/salaries/:salaryId', c.updateEmployeeSalary);
router.delete('/employees/:id/salaries/:salaryId', c.deleteEmployeeSalary);

router.post('/salaries/bulk', c.bulkSalary);
router.get('/templates', c.listTemplates);
router.post('/templates', c.saveTemplate);
router.put('/templates/:id', c.saveTemplate);
router.delete('/templates/:id', c.deleteTemplate);

router.get('/settings', c.getSettings);
router.put('/settings', c.saveSettings);
router.post('/settings/accounts', c.setUpAccounts);

router.get('/runs', c.listRuns);
router.post('/runs', c.startRun);
router.get('/runs/:id', c.getRun);
router.delete('/runs/:id', c.removeRun);
router.post('/runs/:id/refresh', c.refresh);
router.patch('/runs/:id/items/:itemId', c.editItem);
router.post('/runs/:id/approve', c.approve);
router.post('/runs/:id/reopen', c.reopen);
router.post('/runs/:id/pay', c.pay);
router.get('/runs/:id/payslips.pdf', c.payslipsPdf);
router.post('/payments/:paymentId/undo', c.undoPay);

router.get('/payslips', c.listPayslips);

router.get('/leave', p.getLeave);
router.post('/attendance', p.postAttendance);
router.post('/employees/:id/leaves', p.putLeave);
router.put('/employees/:id/leaves/:leaveId', p.putLeave);
router.delete('/employees/:id/leaves/:leaveId', p.deleteLeave);
router.put('/employees/:id/leave-terms', p.putLeaveTerms);

router.get('/loans', p.getLoans);
router.post('/loans', p.postLoan);
router.put('/loans/:id/plan', p.putPlan);
router.delete('/loans/:id', p.deleteLoan);

router.get('/driver-salaries', p.getDriverSalaries);

router.get('/charges', p.getCharges);
router.post('/charges', p.postCharge);
router.put('/charges/:id', p.putCharge);
router.delete('/charges/:id', p.deleteCharge);
router.get('/expenses/:id/charge', p.getExpenseCharge);

router.get('/service', p.getService);
router.post('/service/provision', p.postProvision);
router.get('/employees/:id/settlement', p.getSettlementFigures);
router.post('/employees/:id/settlement', p.postSettlement);
router.post('/settlements/:id/pay', p.postSettlementPayment);
router.post('/settlements/:id/undo', p.postSettlementUndo);

router.get('/reports', p.getReport);

export default router;
