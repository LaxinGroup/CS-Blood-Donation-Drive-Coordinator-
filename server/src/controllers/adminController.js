const DataStore = require('../db/store');
const { deleteNeonAuthUser, isNeonAuthAdminConfigured } = require('../services/neonAuthAdmin');

const AdminController = {
    // List all users
    async getUsers(req, res, next) {
        try {
            const users = await DataStore.getAllUsers();
            return res.status(200).json({
                success: true,
                count: users.length,
                users
            });
        } catch (err) {
            next(err);
        }
    },

    // Update user role
    async updateUserRole(req, res, next) {
        try {
            const { id } = req.params;
            const { role } = req.body;

            if (id === req.user.id) {
                return res.status(400).json({ success: false, message: 'You cannot change your own role.' });
            }

            if (!['DONOR', 'COORDINATOR', 'STAFF', 'ADMIN'].includes(role)) {
                return res.status(400).json({ success: false, message: 'Invalid role specified.' });
            }

            const updated = await DataStore.updateUser(id, { role });
            if (!updated) {
                return res.status(404).json({ success: false, message: 'User not found.' });
            }

            await DataStore.logAudit({
                user_id: req.user.id,
                action: 'USER_ROLE_CHANGED',
                details: { target_user_id: id, new_role: role },
                ip_address: req.ip
            });

            const safeUser = updated;
            return res.status(200).json({
                success: true,
                message: `User role updated to ${role}.`,
                user: safeUser
            });
        } catch (err) {
            next(err);
        }
    },

    // Delete a user: their Neon Auth login first, then the app profile and everything that
    // cascades from it. Neon first, so a failure there never leaves someone able to sign in
    // and be re-created as a fresh donor. A retry is safe: Neon's 404 counts as already deleted.
    async deleteUser(req, res, next) {
        try {
            const { id } = req.params;
            if (id === req.user.id) {
                return res.status(400).json({ success: false, message: 'You cannot delete your own account.' });
            }
            if (!isNeonAuthAdminConfigured()) {
                return res.status(503).json({ success: false, message: "User deletion isn't configured. Nothing was deleted." });
            }

            const target = await DataStore.findUserById(id);
            if (!target) {
                return res.status(404).json({ success: false, message: 'User not found.' });
            }

            const hasNeonLogin = Boolean(target.auth_user_id);
            if (hasNeonLogin) {
                await deleteNeonAuthUser(target.auth_user_id);
            }

            const deleted = await DataStore.deleteUserCascade(id);

            await DataStore.logAudit({
                user_id: req.user.id,
                action: 'USER_DELETED',
                details: { target_user_id: id, email: deleted.email, role: deleted.role, neon_login_deleted: hasNeonLogin },
                ip_address: req.ip
            });

            return res.status(200).json({
                success: true,
                message: `${deleted.full_name} was deleted.`
            });
        } catch (err) {
            next(err);
        }
    },

    // Delete a drive after notifying donors with active bookings
    async deleteDrive(req, res, next) {
        try {
            const { id } = req.params;
            const { title, notified_count } = await DataStore.deleteDriveAndNotify(id);

            await DataStore.logAudit({
                user_id: req.user.id,
                action: 'DRIVE_DELETED',
                details: { drive_id: id, title, notified_count, by: 'ADMIN' },
                ip_address: req.ip
            });

            return res.status(200).json({
                success: true,
                message: 'Blood drive deleted.',
                notified_count
            });
        } catch (err) {
            next(err);
        }
    },

    // Get audit logs
    async getAuditLogs(req, res, next) {
        try {
            const logs = await DataStore.getAuditLogs(100);
            return res.status(200).json({
                success: true,
                count: logs.length,
                logs
            });
        } catch (err) {
            next(err);
        }
    }
};

module.exports = AdminController;
