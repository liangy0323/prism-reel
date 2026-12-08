import { createPinia } from 'pinia';
import { createApp } from 'vue';

import App from './App.vue';
import { setupTheme } from '@/composables/use-theme';
import router from '@/router';
import { useThemeStore } from '@/stores';
import '@/assets/styles/index.scss';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(router);
setupTheme(useThemeStore(pinia));
app.mount('#root');
