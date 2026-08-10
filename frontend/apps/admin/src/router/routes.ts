import {
  BarChart3Icon,
  ClipboardListIcon,
  FolderKanbanIcon,
  HeadphonesIcon,
  LayoutDashboardIcon,
  ServerIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
  WalletIcon,
} from 'lucide-vue-next';
import { RouteRecordRaw, RouterView } from 'vue-router';

import { RoleName } from '../enums';
import AuthLayout from '../layouts/AuthLayout.vue';
import BasicLayout from '../layouts/BasicLayout.vue';
import { i18n } from '../locales';

export const routes = [
  {
    path: '/auth',
    component: AuthLayout,
    hideInMenu: true,
    children: [
      {
        path: '/auth/login',
        name: 'login',
        component: () => import('../views/login/Login.vue'),
      },
    ],
  },
  {
    path: '/',
    component: BasicLayout,
    meta: { roles: [RoleName.Admin, RoleName.User] },
    children: [
      {
        path: '/',
        redirect: '/members/list',
      },
      // {
      //   path: '/dashboard',
      //   name: 'dashboard',
      //   meta: {
      //     icon: LayoutDashboardIcon,
      //     get title() {
      //       return i18n.global.t('dashboard.title');
      //     },
      //   },
      //   component: RouterView,
      //   children: [
      //     {
      //       path: '/dashboard/overview',
      //       name: 'overview',
      //       meta: { title: '运营概览' },
      //       component: () => import('../views/dashboard/Overview.vue'),
      //     },
      //   ],
      // },
      {
        path: '/members',
        name: 'members',
        meta: { icon: UsersIcon, title: '用户管理' },
        component: RouterView,
        children: [
          {
            path: '/members/list',
            name: 'membersList',
            meta: { title: '用户列表' },
            component: () => import('../views/members/List.vue'),
          },
          {
            path: '/members/detail/:address',
            name: 'memberDetail',
            hideInMenu: true,
            meta: { title: '交易记录' },
            component: () => import('../views/members/Detail.vue'),
          },
        ],
      },
      {
        path: '/analytics',
        name: 'analytics',
        meta: { icon: BarChart3Icon, title: '数据分析' },
        hideInMenu: true,
        component: RouterView,
        children: [
          {
            path: '/analytics/overview',
            name: 'analyticsOverview',
            meta: { title: '平台分析' },
            component: () => import('../views/analytics/Overview.vue'),
          },
          {
            path: '/analytics/projects',
            name: 'analyticsProjects',
            meta: { title: '项目分析' },
            component: () => import('../views/analytics/Projects.vue'),
          },
          {
            path: '/analytics/users',
            name: 'analyticsUsers',
            meta: { title: '用户分析' },
            component: () => import('../views/analytics/Users.vue'),
          },
        ],
      },
      {
        path: '/projects',
        name: 'projects',
        meta: { icon: FolderKanbanIcon, title: '项目管理' },
        component: RouterView,
        children: [
          {
            path: '/projects/list',
            name: 'projectsList',
            meta: { title: '项目列表' },
            component: () => import('../views/projects/List.vue'),
          },
          // {
          //   path: '/projects/market',
          //   name: 'projectsMarket',
          //   meta: { title: '市场目录' },
          //   component: () => import('../views/projects/Market.vue'),
          // },
          {
            path: '/projects/transactions',
            name: 'projectsTransactions',
            meta: { title: '交易记录' },
            component: () => import('../views/analytics/Transactions.vue'),
          },
          {
            path: '/projects/detail/:address',
            name: 'projectDetail',
            hideInMenu: true,
            meta: { title: '项目详情' },
            component: () => import('../views/projects/Detail.vue'),
          },
        ],
      },
      {
        path: '/support',
        name: 'support',
        hideInMenu: true,
        meta: { icon: HeadphonesIcon, title: '客服中心' },
        component: RouterView,
        children: [
          {
            path: '/support/conversations',
            name: 'supportConversations',
            meta: { title: '会话列表' },
            component: () => import('../views/support/Conversations.vue'),
          },
          {
            path: '/support/conversations/:id',
            name: 'supportConversationDetail',
            hideInMenu: true,
            meta: { title: '会话详情' },
            component: () => import('../views/support/ConversationDetail.vue'),
          },
          {
            path: '/support/canned-replies',
            name: 'cannedReplies',
            meta: { title: '快捷回复' },
            component: () => import('../views/support/CannedReplies.vue'),
          },
        ],
      },
      {
        path: '/system',
        name: 'system',
        meta: { icon: SettingsIcon, title: '系统管理' },
        component: RouterView,
        children: [
          // {
          //   path: '/system/configs',
          //   name: 'systemConfigs',
          //   meta: { title: '平台配置' },
          //   component: () => import('../views/system/Configs.vue'),
          // },
          {
            path: '/system/project-multipliers',
            name: 'systemProjectMultipliers',
            meta: { title: '项目积分倍率' },
            component: () => import('../views/system/ProjectMultipliers.vue'),
          },
          // {
          //   path: '/system/diagnostics',
          //   name: 'systemDiagnostics',
          //   meta: { title: '系统诊断' },
          //   component: () => import('../views/system/Diagnostics.vue'),
          // },
          // {
          //   path: '/system/graylist',
          //   name: 'systemGraylist',
          //   meta: { title: '灰名单' },
          //   component: () => import('../views/system/Graylist.vue'),
          // },
          // {
          //   path: '/system/multisig',
          //   name: 'systemMultisig',
          //   meta: { title: '多签管理' },
          //   component: () => import('../views/system/Multisig.vue'),
          // },
          {
            path: '/system/rbac',
            name: 'systemRbac',
            meta: { title: '权限管理' },
            component: () => import('../views/system/Rbac.vue'),
          },
          // {
          //   path: '/system/announcements',
          //   name: 'systemAnnouncements',
          //   meta: { title: '平台公告' },
          //   component: () => import('../views/system/Announcements.vue'),
          // },
        ],
      },
      {
        path: '/audit',
        name: 'audit',
        meta: { icon: ClipboardListIcon, title: '审计日志' },
        hideInMenu: true,
        component: RouterView,
        children: [
          // {
          //   path: '/audit/config-logs',
          //   name: 'auditConfigLogs',
          //   meta: { title: '配置审计' },
          //   component: () => import('../views/audit/ConfigLogs.vue'),
          // },
          {
            path: '/audit/action-logs',
            name: 'auditActionLogs',
            meta: { title: '操作审计' },
            component: () => import('../views/audit/ActionLogs.vue'),
          },
          {
            path: '/audit/operation-ledger',
            name: 'auditOperationLedger',
            meta: { title: '操作账本' },
            component: () => import('../views/audit/OperationLedger.vue'),
          },
          {
            path: '/audit/fee-ledger',
            name: 'auditFeeLedger',
            meta: { title: '费用收入账本' },
            component: () => import('../views/audit/FeeIncomeLedger.vue'),
          },
        ],
      },
      {
        path: '/treasury',
        name: 'treasury',
        meta: { icon: WalletIcon, title: '国库' },
        component: RouterView,
        children: [
          {
            path: '/treasury/income-records',
            name: 'treasuryIncomeRecords',
            meta: { title: '收入记录' },
            component: () => import('../views/treasury/IncomeRecords.vue'),
          },
        ],
      },
      // {
      //   path: '/ops',
      //   name: 'ops',
      //   meta: { icon: ServerIcon, title: '运维监控' },
      //   component: RouterView,
      //   children: [
      //     {
      //       path: '/ops/smoke-runs',
      //       name: 'opsSmokeRuns',
      //       meta: { title: 'Smoke Runs' },
      //       component: () => import('../views/ops/SmokeRuns.vue'),
      //     },
      //     {
      //       path: '/ops/indexer-runs',
      //       name: 'opsIndexerRuns',
      //       meta: { title: 'Indexer Runs' },
      //       component: () => import('../views/ops/IndexerRuns.vue'),
      //     },
      //     {
      //       path: '/ops/rpc-health',
      //       name: 'opsRpcHealth',
      //       meta: { title: 'RPC 健康' },
      //       component: () => import('../views/ops/RpcHealth.vue'),
      //     },
      //   ],
      // },
      {
        path: '/profile',
        name: 'profile',
        meta: {
          icon: ShieldIcon,
          get title() {
            return i18n.global.t('profile.title');
          },
        },
        component: () => import('../views/profile/Profile.vue'),
        hideInMenu: true,
      },
      {
        path: '/404',
        name: '404',
        hideInMenu: true,
        component: () => import('../views/404.vue'),
      },
      {
        path: ':pathMatch(.*)',
        redirect: '/404',
      },
    ],
  },
] as RouteRecordRaw[];
