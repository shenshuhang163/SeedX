import NProgress from 'nprogress';
import { createRouter, createWebHashHistory } from 'vue-router';

import 'nprogress/nprogress.css';

import { routes } from './routes';

export { routes };

NProgress.configure({ showSpinner: false });

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) {
      return savedPosition;
    }

    return { top: 0 };
  },
});

router.beforeEach(async (to, _from, next) => {
  NProgress.start();

  next();
});

router.afterEach(() => {
  NProgress.done();
});
