(function initAdminPanel() {
  const { createApp, ref, computed, onMounted } = Vue;
  const { url: supabaseUrl, key: supabaseAnonKey } = window.SUPABASE_PUBLIC_CONFIG;

  // Supabase yanıtları tarayıcı veya Service Worker önbelleğinden gelmemeli.
  const noStoreFetch = (input, init = {}) => fetch(input, { ...init, cache: 'no-store' });
  const db = window.supabase.createClient(supabaseUrl, supabaseAnonKey, {
    global: { fetch: noStoreFetch }
  });

  createApp({
    setup() {
      const ready = ref(false);
      const session = ref(null);
      const isAdmin = ref(false);
      const isLoggingIn = ref(false);
      const errorMessage = ref('');
      const statusMessage = ref('');
      const statusType = ref('success');
      const dumpInProgress = ref(false);
      const loginForm = ref({ email: '', password: '' });

      // Kullanıcı yönetimi durumu
      const users = ref([]);
      const usersLoading = ref(false);
      const usersError = ref('');
      const usersPolicyWarning = ref(false);
      const userSearch = ref('');
      const userRoleFilter = ref('all');
      const isAddingUser = ref(false);
      const busyEmail = ref('');
      const newUser = ref({ email: '', role: 'member', enabled: true });

      const userEmail = computed(() => session.value?.user?.email || '');

      const isCurrentUser = (user) =>
        String(user?.email || '').trim().toLowerCase() === userEmail.value.trim().toLowerCase();

      const activeAdminCount = computed(() =>
        users.value.filter(u => u.role === 'admin' && u.enabled).length
      );

      const userStats = computed(() => ({
        total: users.value.length,
        admins: users.value.filter(u => u.role === 'admin').length,
        members: users.value.filter(u => u.role !== 'admin').length,
        inactive: users.value.filter(u => !u.enabled).length
      }));

      const filteredUsers = computed(() => {
        const query = userSearch.value.trim().toLowerCase();
        return users.value
          .filter((user) => {
            if (userRoleFilter.value !== 'all' && user.role !== userRoleFilter.value) return false;
            if (query && !String(user.email || '').toLowerCase().includes(query)) return false;
            return true;
          })
          .sort((a, b) => {
            if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
            if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
            return String(a.email || '').localeCompare(String(b.email || ''), 'tr');
          });
      });

      const setStatus = (message, type = 'success') => {
        statusMessage.value = message;
        statusType.value = type;
      };

      const clearStatus = () => {
        statusMessage.value = '';
      };

      const isRlsError = (error) => {
        const msg = String(error?.message || '');
        return error?.code === '42501' || /row-level security|permission denied/i.test(msg);
      };

      const formatUserError = (error, fallback) => {
        const msg = String(error?.message || '');
        if (error?.code === '23505' || /duplicate key/i.test(msg)) {
          return 'Bu e-posta adresi zaten kullanıcı listesinde kayıtlı.';
        }
        if (isRlsError(error)) {
          const detail = msg ? ` (${msg})` : '';
          return `Yetki hatası${detail}: supabase/admin-users.sql dosyasını Supabase SQL Editor'da çalıştırdığınızdan emin olun.`;
        }
        return msg || fallback;
      };

      const formatDate = (value) => {
        if (!value) return '-';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '-';
        return new Intl.DateTimeFormat('tr-TR', {
          dateStyle: 'medium',
          timeStyle: 'short'
        }).format(date);
      };

      const fetchUsers = async () => {
        if (!isAdmin.value) return;
        usersLoading.value = true;
        usersError.value = '';
        usersPolicyWarning.value = false;

        try {
          const { data, error } = await db
            .from('allowed_users')
            .select('email, role, enabled, created_at')
            .order('created_at', { ascending: true });

          if (error) {
            usersError.value = formatUserError(error, 'Kullanıcı listesi yüklenemedi.');
            if (isRlsError(error)) usersPolicyWarning.value = true;
            return;
          }

          users.value = data || [];
          // Giriş yapan kullanıcı admin olduğu için allowed_users tablosunda en az kendisi olmalıdır.
          // 0 kayıt dönmesi, tablo üzerinde SELECT RLS politikasının henüz tanımlanmadığını gösterir.
          if (users.value.length === 0) {
            usersPolicyWarning.value = true;
          }
        } catch (error) {
          usersError.value = `Kullanıcı listesi yüklenemedi: ${error.message}`;
        } finally {
          usersLoading.value = false;
        }
      };

      const addUser = async () => {
        if (!isAdmin.value || isAddingUser.value) return;
        clearStatus();

        const email = String(newUser.value.email || '').trim().toLowerCase();
        const role = newUser.value.role === 'admin' ? 'admin' : 'member';
        const enabled = Boolean(newUser.value.enabled);

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          setStatus('Lütfen geçerli bir e-posta adresi girin.', 'error');
          return;
        }

        isAddingUser.value = true;
        try {
          const { error } = await db
            .from('allowed_users')
            .insert({ email, role, enabled });

          if (error) {
            if (isRlsError(error)) usersPolicyWarning.value = true;
            setStatus(formatUserError(error, 'Kullanıcı eklenemedi.'), 'error');
            return;
          }

          newUser.value = { email: '', role: 'member', enabled: true };
          await fetchUsers();
          setStatus(
            `${email} kullanıcısı ${role === 'admin' ? 'Admin' : 'Üye'} olarak eklendi.`,
            'success'
          );
        } finally {
          isAddingUser.value = false;
        }
      };

      const toggleAdminRole = async (user) => {
        if (!isAdmin.value || busyEmail.value) return;
        clearStatus();

        if (isCurrentUser(user)) {
          setStatus('Kendi admin yetkinizi bu ekrandan değiştiremezsiniz.', 'error');
          return;
        }

        const nextRole = user.role === 'admin' ? 'member' : 'admin';
        if (user.role === 'admin' && user.enabled && activeAdminCount.value <= 1) {
          setStatus('Sistemde en az bir aktif admin kalmalıdır.', 'error');
          return;
        }

        const confirmText = nextRole === 'admin'
          ? `${user.email} kullanıcısına admin yetkisi vermek istiyor musunuz?`
          : `${user.email} kullanıcısının admin yetkisini geri almak istiyor musunuz?`;
        if (!confirm(confirmText)) return;

        busyEmail.value = user.email;
        try {
          const { error } = await db
            .from('allowed_users')
            .update({ role: nextRole })
            .eq('email', user.email);

          if (error) {
            if (isRlsError(error)) usersPolicyWarning.value = true;
            setStatus(formatUserError(error, 'Yetki güncellenemedi.'), 'error');
            return;
          }

          await fetchUsers();
          setStatus(
            nextRole === 'admin'
              ? `${user.email} kullanıcısına admin yetkisi verildi.`
              : `${user.email} kullanıcısının admin yetkisi geri alındı (Üye yapıldı).`,
            'success'
          );
        } finally {
          busyEmail.value = '';
        }
      };

      const toggleUserEnabled = async (user) => {
        if (!isAdmin.value || busyEmail.value) return;
        clearStatus();

        if (isCurrentUser(user)) {
          setStatus('Kendi hesabınızı pasif yapamazsınız.', 'error');
          return;
        }

        const nextEnabled = !user.enabled;
        if (!nextEnabled && user.role === 'admin' && activeAdminCount.value <= 1) {
          setStatus('Sistemde en az bir aktif admin kalmalıdır.', 'error');
          return;
        }

        if (!nextEnabled) {
          const ok = confirm(
            `${user.email} kullanıcısını pasif yapmak istiyor musunuz? Pasif kullanıcı uygulamaya giriş yapamaz.`
          );
          if (!ok) return;
        }

        busyEmail.value = user.email;
        try {
          const { error } = await db
            .from('allowed_users')
            .update({ enabled: nextEnabled })
            .eq('email', user.email);

          if (error) {
            if (isRlsError(error)) usersPolicyWarning.value = true;
            setStatus(formatUserError(error, 'Kullanıcı durumu güncellenemedi.'), 'error');
            return;
          }

          await fetchUsers();
          setStatus(
            nextEnabled
              ? `${user.email} kullanıcısı aktif edildi.`
              : `${user.email} kullanıcısı pasif yapıldı.`,
            'success'
          );
        } finally {
          busyEmail.value = '';
        }
      };

      const deleteUser = async (user) => {
        if (!isAdmin.value || busyEmail.value) return;
        clearStatus();

        if (isCurrentUser(user)) {
          setStatus('Kendi hesabınızı silemezsiniz.', 'error');
          return;
        }

        if (user.role === 'admin' && user.enabled && activeAdminCount.value <= 1) {
          setStatus('Sistemde en az bir aktif admin kalmalıdır.', 'error');
          return;
        }

        const ok = confirm(
          `${user.email} kullanıcısını yetkili listesinden kalıcı olarak silmek istiyor musunuz?\n\nBu işlemden sonra kullanıcı uygulamaya giriş yapamaz.`
        );
        if (!ok) return;

        busyEmail.value = user.email;
        try {
          const { error } = await db
            .from('allowed_users')
            .delete()
            .eq('email', user.email);

          if (error) {
            if (isRlsError(error)) usersPolicyWarning.value = true;
            setStatus(formatUserError(error, 'Kullanıcı silinemedi.'), 'error');
            return;
          }

          await fetchUsers();
          setStatus(`${user.email} kullanıcısı yetkili listesinden silindi.`, 'success');
        } finally {
          busyEmail.value = '';
        }
      };

      const authenticate = async (currentSession) => {
        session.value = currentSession;
        errorMessage.value = '';

        if (!currentSession) {
          isAdmin.value = false;
          users.value = [];
          usersError.value = '';
          usersPolicyWarning.value = false;
          ready.value = true;
          return;
        }

        const { data: role, error: roleError } = await db.rpc('get_my_role');
        const normalizedRole = Array.isArray(role) ? role[0]?.role : role;
        isAdmin.value = String(normalizedRole || '').trim().toLowerCase() === 'admin';

        if (roleError) {
          errorMessage.value = `Rol kontrolü başarısız: ${roleError.message}`;
        } else if (!isAdmin.value) {
          errorMessage.value = 'Bu kullanıcı admin yetkisine sahip değil.';
        }

        ready.value = true;

        if (isAdmin.value) {
          await fetchUsers();
        }
      };

      const login = async () => {
        if (isLoggingIn.value) return;
        errorMessage.value = '';
        isLoggingIn.value = true;

        try {
          const { data, error } = await db.auth.signInWithPassword({
            email: loginForm.value.email.trim().toLowerCase(),
            password: loginForm.value.password
          });

          if (error) {
            errorMessage.value = 'E-posta veya şifre hatalı.';
            return;
          }

          const { data: sessionData } = await db.auth.getSession();
          await authenticate(sessionData.session || data.session);
        } finally {
          isLoggingIn.value = false;
        }
      };

      const logout = async () => {
        await db.auth.signOut({ scope: 'local' });
        session.value = null;
        isAdmin.value = false;
        users.value = [];
        usersError.value = '';
        usersPolicyWarning.value = false;
        clearStatus();
      };

      const downloadDatabaseDump = async () => {
        if (!isAdmin.value || dumpInProgress.value) return;
        dumpInProgress.value = true;
        clearStatus();

        try {
          const sql = await window.DatabaseDump.createSqlDump(db);
          const blob = new Blob([sql], { type: 'application/sql;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          const now = new Date();
          const pad = value => String(value).padStart(2, '0');
          const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
          const filename = `DatabaseDump_${timestamp}.sql`;

          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);

          setStatus(`SQL yedeği oluşturuldu ve indirildi: ${filename}`, 'success');
        } catch (error) {
          console.error('SQL dump oluşturulamadı:', error);
          setStatus(`SQL dump oluşturulamadı: ${error.message}`, 'error');
        } finally {
          dumpInProgress.value = false;
        }
      };

      onMounted(() => {
        db.auth.getSession()
          .then(({ data }) => authenticate(data.session))
          .catch(() => {
            errorMessage.value = 'Oturum kontrol edilemedi. Lütfen sayfayı yenileyin.';
            ready.value = true;
          });

        db.auth.onAuthStateChange((event, nextSession) => {
          setTimeout(() => {
            if (event === 'SIGNED_OUT') {
              session.value = null;
              isAdmin.value = false;
              users.value = [];
              usersError.value = '';
              usersPolicyWarning.value = false;
              ready.value = true;
            } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
              authenticate(nextSession);
            }
          }, 0);
        });
      });

      return {
        ready,
        session,
        isAdmin,
        isLoggingIn,
        userEmail,
        errorMessage,
        statusMessage,
        statusType,
        clearStatus,
        dumpInProgress,
        loginForm,
        login,
        logout,
        downloadDatabaseDump,
        users,
        usersLoading,
        usersError,
        usersPolicyWarning,
        userSearch,
        userRoleFilter,
        userStats,
        filteredUsers,
        newUser,
        isAddingUser,
        busyEmail,
        isCurrentUser,
        formatDate,
        fetchUsers,
        addUser,
        toggleAdminRole,
        toggleUserEnabled,
        deleteUser
      };
    }
  }).mount('#app');
})();
