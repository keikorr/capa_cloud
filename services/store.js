/**
 * Capaxero Cloud — Gerenciador de Estado e Interface para Banco de Dados Relacional
 * Encaminha todas as operações para o database.js e mantém compatibilidade total de API.
 */

const db = require('./database');

class StoreFacade {
  constructor() {
    this.db = db;
  }

  // Acessores para compatibilidade
  get branches() { return this.db.tables.branches; }
  get depots() { return this.db.tables.depots; }
  get operators() { return this.db.tables.users; }
  get transactions() { return this.db.tables.transactions; }
  get alerts() { return this.db.tables.alerts; }
  get pendingOrders() { return this.db.pendingOrders; }
  get checkouts() { return this.db.pendingOrders; }
  get totems() {
    return new Map(this.db.tables.totems.map(t => [t.devno, t]));
  }

  authenticateOperator(companyNo, userName, userPwd) {
    const user = this.db.authenticateUser(userName, userPwd);
    if (!user) return null;

    return {
      compno: "87550094",
      logno: user.username,
      cocode: (companyNo || user.company_name || "CAPAXERO").toUpperCase(),
      langkind: 2,
      branno: "BR-01",
      corpno: "CORP-01",
      usertype: user.role === 'CRPADMIN' ? 1 : 2,
      secretkey: "CAPAXERO_SECRET_KEY_2026",
      username: user.responsible_name || user.username,
      role: user.role,
      id: user.id
    };
  }

  createUser(data) { return this.db.createUser(data); }
  deleteUser(id) { return this.db.deleteUser(id); }
  authenticateUser(login, password) { return this.db.authenticateUser(login, password); }
  getUserById(id) { return this.db.getUserById(id); }
  verifyUserPassword(userId, password) { return this.db.verifyUserPassword(userId, password); }
  changeUserPassword(userId, newPassword) { return this.db.changeUserPassword(userId, newPassword); }
  updateUserProfile(userId, updates) { return this.db.updateUserProfile(userId, updates); }
  getUsersList() { return this.db.getUsersList(); }

  hasPermission(user, perm) { return this.db.hasPermission(user, perm); }
  isEmployeeActive(employee) { return this.db.isEmployeeActive(employee); }
  getEmployees(employerId) { return this.db.getEmployees(employerId); }
  getEmployeeRaw(id) { return this.db.getEmployeeRaw(id); }
  createEmployee(employerId, data) { return this.db.createEmployee(employerId, data); }
  updateEmployee(id, data) { return this.db.updateEmployee(id, data); }
  deleteEmployee(id) { return this.db.deleteEmployee(id); }

  getBranchesList() { return this.db.getBranchesList(); }
  addBranch(data) { return this.db.addBranch(data); }

  getDepotsList(userFilter) { return this.db.getDepotsList(userFilter); }
  addDepot(data) { return this.db.addDepot(data); }
  deleteDepot(depotno) { return this.db.deleteDepot(depotno); }
  relocateTotem(devno, depotno) { return this.db.relocateTotem(devno, depotno); }

  getOwnersList() { return this.db.getOwnersList(); }
  setTotemOwner(devno, owner) { return this.db.setTotemOwner(devno, owner); }
  transferTotemOwner(devno, targetUserId) { return this.db.transferTotemOwner(devno, targetUserId); }

  getTotemsList(userFilter) { return this.db.getTotemsList(userFilter); }
  getTotem(devno) { return this.db.getTotem(devno); }
  canUserSeeTotem(user, devno) { return this.db.canUserSeeTotem(user, devno); }
  maskTotemCredentials(totem, isAdmin) { return this.db.maskTotemCredentials(totem, isAdmin); }
  upsertTotem(data) { return this.db.upsertTotem(data); }
  deleteTotem(devno) { return this.db.deleteTotem(devno); }
  updateTotemConfig(devno, config, userRole) { return this.db.updateTotemConfig(devno, config, userRole); }

  createCheckout(data) {
    return this.createPendingOrder(data);
  }

  getCheckout(orderId) {
    return this.getPendingOrder(orderId);
  }

  createPendingOrder(order) { return this.db.createPendingOrder(order); }
  getPendingOrder(orderId) { return this.db.getPendingOrder(orderId); }
  updatePendingOrder(orderId, updates) { return this.db.updatePendingOrder(orderId, updates); }

  updateHeartbeat(devno, telemetry) { return this.db.updateHeartbeat(devno, telemetry); }
  markStaleTotemsOffline(timeoutMs) { return this.db.markStaleTotemsOffline(timeoutMs); }
  markTotemOffline(devno) { return this.db.markTotemOffline(devno); }
  addTransaction(tx) { return this.db.addTransaction(tx); }
  getTransactions(limit, userFilter) { return this.db.getTransactions(limit, userFilter); }

  recordCycleComplete(devno, cycleData) { return this.db.recordCycleComplete(devno, cycleData); }
  addAlert(alert) { return this.db.addAlert(alert); }
  openMaintenanceOrder(devno, data) { return this.db.openMaintenanceOrder(devno, data); }
  addMaintenanceComment(alertId, data) { return this.db.addMaintenanceComment(alertId, data); }
  saveMaintenanceReport(alertId, report, author) { return this.db.saveMaintenanceReport(alertId, report, author); }
  getOmLinkToken(alertId, author) { return this.db.getOmLinkToken(alertId, author); }
  regenerateOmLinkToken(alertId, author) { return this.db.regenerateOmLinkToken(alertId, author); }
  getAlertByOmLinkToken(token) { return this.db.getAlertByOmLinkToken(token); }
  getSuppliesOverview(user) { return this.db.getSuppliesOverview(user); }
  getCostConfig() { return this.db.getCostConfig(); }
  getCostItem(id) { return this.db.getCostItem(id); }
  createCostItem(data) { return this.db.createCostItem(data); }
  updateCostItem(id, data) { return this.db.updateCostItem(id, data); }
  deleteCostItem(id) { return this.db.deleteCostItem(id); }
  updateCostSettings(data) { return this.db.updateCostSettings(data); }
  getSupply(id) { return this.db.getSupply(id); }
  canEditSupply(user, supply) { return this.db.canEditSupply(user, supply); }
  createSupply(data, user) { return this.db.createSupply(data, user); }
  updateSupply(id, data) { return this.db.updateSupply(id, data); }
  archiveSupply(id) { return this.db.archiveSupply(id); }
  getSupplyInstall(id) { return this.db.getSupplyInstall(id); }
  installSupply(devno, supply, data, user) { return this.db.installSupply(devno, supply, data, user); }
  removeSupplyInstall(id, user) { return this.db.removeSupplyInstall(id, user); }
  getAlerts(activeOnly, userFilter) { return this.db.getAlerts(activeOnly, userFilter); }
  resolveAlert(id) { return this.db.resolveAlert(id); }
  clearAllMaintenanceOrders(userFilter) { return this.db.clearAllMaintenanceOrders(userFilter); }

  getWeeklyRoute(userFilter) { return this.db.getWeeklyRoute(userFilter); }
  addWeeklyRouteStop(data) { return this.db.addWeeklyRouteStop(data); }
  updateWeeklyRouteOrder(orderedIds) { return this.db.updateWeeklyRouteOrder(orderedIds); }
  deleteWeeklyRouteStop(id) { return this.db.deleteWeeklyRouteStop(id); }
  clearWeeklyRoute() { return this.db.clearWeeklyRoute(); }

  getStats(userFilter) { return this.db.getStats(userFilter); }
  getIncomeReport(userFilter) { return this.db.getIncomeReport(userFilter); }

  getSystemSettings() { return this.db.getSystemSettings(); }
  updateSystemSettings(updates) { return this.db.updateSystemSettings(updates); }

  getReferralsList() { return this.db.getReferralsList(); }
  getReferral(code) { return this.db.getReferral(code); }
  addReferral(data) { return this.db.addReferral(data); }
  deleteReferral(code) { return this.db.deleteReferral(code); }
  redeemReferral(code, totemId, details) { return this.db.redeemReferral(code, totemId, details); }
  canManageReferral(user, referral) { return this.db.canManageReferral(user, referral); }
  referralBlockReason(referral, totemId) { return this.db.referralBlockReason(referral, totemId); }
  referralPayoutSummary(opts) { return this.db.referralPayoutSummary(opts); }
  getReferralPayouts() { return this.db.getReferralPayouts(); }
  getReferralPayout(id) { return this.db.getReferralPayout(id); }
  overlappingReferralPayout(opts) { return this.db.overlappingReferralPayout(opts); }
  createReferralPayout(opts) { return this.db.createReferralPayout(opts); }
  setReferralPayoutStatus(id, paid, by) { return this.db.setReferralPayoutStatus(id, paid, by); }
  deleteReferralPayout(id) { return this.db.deleteReferralPayout(id); }
  getCouponsList() { return this.db.getCouponsList(); }
  getCoupon(code) { return this.db.getCoupon(code); }
  addCoupon(data) { return this.db.addCoupon(data); }
  deleteCoupon(code) { return this.db.deleteCoupon(code); }
  resetCoupon(code) { return this.db.resetCoupon(code); }
  redeemCoupon(code, totemId, details) { return this.db.redeemCoupon(code, totemId, details); }
  resetCoupons(scope, onlyFor) { return this.db.resetCoupons(scope, onlyFor); }
  couponOwnerIdFor(user) { return this.db.couponOwnerIdFor(user); }
  canManageCoupon(user, coupon) { return this.db.canManageCoupon(user, coupon); }
  couponValidOnTotem(coupon, totemId) { return this.db.couponValidOnTotem(coupon, totemId); }
  checkCouponCpf(coupon, cpf) { return this.db.checkCouponCpf(coupon, cpf); }
  countCpfUsages(coupon, cpf) { return this.db.countCpfUsages(coupon, cpf); }
  getCouponRedemptions(code) { return this.db.getCouponRedemptions(code); }
  getAllCouponRedemptions() { return this.db.getAllCouponRedemptions(); }
  removeCouponRedemption(code, id) { return this.db.removeCouponRedemption(code, id); }
}

module.exports = new StoreFacade();
