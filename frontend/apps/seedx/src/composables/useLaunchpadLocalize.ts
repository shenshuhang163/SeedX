import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  auditTranslations,
  badgeTranslations,
  proposalTranslations,
} from '@/locales/launchpad-data-translations';
import type { AuditLog, Badge, Message, Project, Proposal, TimelineEvent } from '@/types/launchpad';

function formatTimelineTime(value: string, lang: 'zh' | 'en') {
  if (!value.includes('T')) {
    return value
      .replace('hours ago', '小时前')
      .replace('hour ago', '小时前')
      .replace('day ago', '天前')
      .replace('days ago', '天前')
      .replace('week ago', '周前')
      .replace('weeks ago', '周前');
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-GB', {
    month: lang === 'zh' ? '2-digit' : 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function useLaunchpadLocalize() {
  const { locale } = useI18n();

  const isZh = computed(() => locale.value.startsWith('zh'));
  const lang = computed<'zh' | 'en'>(() => (isZh.value ? 'zh' : 'en'));

  function localizeProject(project: Project): Project {
    return project;
  }

  function localizeProposal(prop: Proposal): Proposal {
    const propDict = proposalTranslations[lang.value];
    if (propDict?.[prop.id]) {
      return {
        ...prop,
        title: propDict[prop.id].title,
        description: propDict[prop.id].description,
      };
    }
    return prop;
  }

  function localizeBadge(bdg: Badge): Badge {
    const bdgDict = badgeTranslations[lang.value];
    if (bdgDict?.[bdg.id]) {
      return {
        ...bdg,
        name: bdgDict[bdg.id].name,
        description: bdgDict[bdg.id].description,
      };
    }
    return bdg;
  }

  function localizeMessage(msg: Message): Message {
    if (lang.value === 'zh') {
      const timeTranslated = msg.time
        .replace('Just now', '刚刚')
        .replace('hour ago', '小时前')
        .replace('hours ago', '小时前')
        .replace('day ago', '天前')
        .replace('days ago', '天前');
      return {
        ...msg,
        time: timeTranslated,
        title: msg.title
          .replace('New Token Deployed', '创世通证发布成功数据锁入')
          .replace('New Ballot Broadcasted', '社区治理新发起全新提案草稿')
          .replace('Security Standard Audited', '安全标准审计完成')
          .replace('NodeX Matrix Labs Sold Out', 'NodeX 矩阵实验室节点售罄')
          .replace('Proposal Executed #1', '提案 #1 已执行')
          .replace('Yield Distributed', '收益已分发')
          .replace('Floor Protection Activated', '地板价保护已激活'),
        content: msg.content
          .replace('parameter standard locked on AVM router!', '发行各项资产与安全金库设定现已绑定入 AVM 合约控制器！')
          .replace('Global ballot proposed:', '发起全网权益投票草稿：')
          .replace('. Voting active.', '，正在大厅公示并征集质押权重中。'),
      };
    }
    return msg;
  }

  function localizeAuditLog(log: AuditLog): AuditLog {
    const auditDict = auditTranslations[lang.value];
    if (auditDict?.[log.id]) {
      return { ...log, message: auditDict[log.id] };
    }

    if (lang.value === 'zh') {
      let localizedMsg = log.message;
      if (log.module === 'SMOKE_RUN') {
        localizedMsg =
          '防砸盘高并发智能溢出漏洞扫描（Gas safety check loops）执行完毕。无重入泄漏。';
      } else if (log.module === 'INDEXER') {
        localizedMsg =
          '由于指令触发，强制要求索引在区块高度扫荡重试。在 AVM 链上交易模型正常重构上线。';
      } else if (log.module === 'RPC_SAMPLE') {
        localizedMsg =
          '对分布式 RPC 进行测速。美东主要网关时延返回 14ms。一切在白名单内正常广播。';
      } else if (log.module === 'MULTISIG') {
        localizedMsg =
          '多方签名（Consensus approved）已集存通过，跃迁路由规则已在链上即刻部署运行。';
      } else if (log.module === 'GOV_EXEC') {
        localizedMsg = localizedMsg
          .replace('Proposal #', '社区议案 #')
          .replace(
            'successfully executed parameters adjustments on-chain.',
            '已锁定法定算力支持阀，托管规则被改写。',
          );
      }
      return { ...log, message: localizedMsg };
    }

    return log;
  }

  function localizeTimelineItem(item: TimelineEvent): TimelineEvent {
    if (!item?.id) return item;

    const eventNameMap: Record<string, string> =
      lang.value === 'zh'
        ? {
            ProjectCreated: '项目创建上线',
            NodeSubscribed: '节点申购',
            TradingStarted: '曲线交易开启',
            Buy: '曲线买入成交',
            Sell: '曲线卖出承兑',
            PledgeCreated: '质押进行中',
            Unpledged: '解除质押',
            GraduationAnnounced: '毕业公告发起',
            GraduationCancelled: '毕业公告取消',
            GraduationExecuted: '池子毕业迁徙',
            LPFeeDistributed: 'LP 手续费分配',
            LaunchFailed: '发售失败',
            VoteCast: '治理投票',
            ProposalCreated: '治理提案发起',
            ProposalExecuted: '治理提案执行',
            Graduation: '池子毕业迁徙',
            NodeSale: '节点首发募集',
            Pledge: '质押进行中',
            Proposal: '治理决定重构',
            Deploy: '通证合约发布',
          }
        : {};

    let localizedMsg = item.msg;
    if (lang.value === 'zh') {
      localizedMsg = localizedMsg
        .replace(
          'Node subscription indexed for 1 node slots.',
          '已为 1 个节点配额完成链上索引登记。',
        )
        .replace(/Node subscription indexed for (\d+) node slots\./g, '已为 $1 个节点配额完成链上索引登记。')
        .replace(
          'Project was created and entered node sale.',
          '项目已创建并进入节点发售阶段。',
        )
        .replace(/subscribed with (\d+(?:\.\d+)?) stable for (\d+(?:\.\d+)?) tokens\./g, '申购节点，支付 $1 稳定币，获得 $2 代币。')
        .replace(/bought (\d+(?:\.\d+)?) tokens for (\d+(?:\.\d+)?) stable\./g, '买入 $1 代币，支付 $2 稳定币。')
        .replace(/sold (\d+(?:\.\d+)?) tokens for (\d+(?:\.\d+)?) stable\./g, '卖出 $1 代币，获得 $2 稳定币。');
    }

    if (item.type === 'Graduation' && lang.value === 'zh') {
      localizedMsg = localizedMsg.replace(
        'Protocol hit target supply reserves. Graduated pool migrated to external pool.',
        '达到目标储备，池子顺利毕业迁移至外部池。',
      );
    }

    const localizedName = eventNameMap[item.type] || item.name;

    const localizedTime =
      lang.value === 'zh'
        ? formatTimelineTime(item.time, 'zh')
        : formatTimelineTime(item.time, 'en');

    return { ...item, name: localizedName, msg: localizedMsg, time: localizedTime };
  }

  return {
    lang,
    isZh,
    localizeProject,
    localizeProposal,
    localizeBadge,
    localizeMessage,
    localizeAuditLog,
    localizeTimelineItem,
  };
}
