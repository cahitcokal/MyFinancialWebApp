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

      const userEmail = computed(() => session.value?.user?.email || '');

      const setStatus = (message, type = 'success') => {
        statusMessage.value = message;
        statusType.value = type;
      };

      const clearStatus = () => {
        statusMessage.value = '';
      };

      const authenticate = async (currentSession) => {
        session.value = currentSession;
        errorMessage.value = '';

        if (!currentSession) {
          isAdmin.value = false;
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
        downloadDatabaseDump
      };
    }
  }).mount('#app');
})();
