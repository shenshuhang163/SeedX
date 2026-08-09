import type { RouteRecordRaw } from 'vue-router';

export const routes = [
  {
    path: '/',
    component: () => import('../layouts/LaunchpadLayout.vue'),
    children: [
      { path: '', redirect: '/home' },
      {
        path: 'home',
        name: 'home',
        component: () => import('../views/home/Home.vue'),
      },
      {
        path: 'projects',
        name: 'projects',
        component: () => import('../views/projects/Projects.vue'),
      },
      {
        path: 'create',
        name: 'create',
        component: () => import('../views/create/CreateProject.vue'),
      },
      {
        path: 'governance',
        name: 'governance',
        component: () => import('../views/governance/Governance.vue'),
      },
      {
        path: 'portfolio',
        name: 'portfolio',
        component: () => import('../views/portfolio/Portfolio.vue'),
      },
      {
        path: 'rewards',
        name: 'rewards',
        component: () => import('../views/rewards/Rewards.vue'),
      },
      {
        path: 'bridge',
        name: 'bridge',
        component: () => import('../views/bridge/Bridge.vue'),
      },
      {
        path: 'operations',
        name: 'operations',
        component: () => import('../views/operations/Operations.vue'),
      },
      {
        path: 'project/:id',
        name: 'project-detail',
        component: () => import('../views/projects/ProjectDetail.vue'),
      },
    ],
  },
  {
    path: '/404',
    name: '404',
    component: () => import('../views/404.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/404',
  },
] as RouteRecordRaw[];
