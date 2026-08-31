import dayjs from 'dayjs';
import { computed, h, onMounted, ref } from 'vue';

import StatusTag from '../components/StatusTag.vue';
import type { StatusCategory } from '../enums/statusLabels';
import { useClipboard } from '../hooks';
import { formatAmount, formatDecimal, MONEY_DATA_INDEXES } from '../utils';

const formatLongText = (text: unknown) => {
  if (!text) return '';
  if (typeof text !== 'string') return text;
  return text.slice(0, 8) + '.....' + text.slice(-8);
};

export type TableColumnProps = {
  title: string;
  dataIndex: string;
  width?: number;
  fixed?: string;
  isLink?: boolean;
  isLongText?: boolean;
  isDecimal?: boolean;
  isMoney?: boolean;
  statusType?: StatusCategory | string;
};

function formatColumns(columns: TableColumnProps[]) {
  const { copy } = useClipboard();

  const getCustomProps = ({
    dataIndex,
    statusType,
    isLink,
    isLongText,
    isDecimal,
    isMoney,
  }: TableColumnProps) => {
    if (statusType) {
      return {
        customRender: ({ text }: { text: unknown }) =>
          h(StatusTag, { value: text, category: statusType as StatusCategory }),
      };
    }

    if (
      [
        'created_at',
        'updated_at',
        'createdAt',
        'updatedAt',
        'lastActiveAt',
        'blockTime',
        'publishedAt',
        'effectiveAt',
        'scheduledEffectiveAt',
      ].includes(dataIndex)
    ) {
      return {
        customRender: ({ text }: { text: string }) =>
          text ? dayjs(text).format('YYYY-MM-DD HH:mm:ss') : '-',
      };
    }

    if (isMoney || MONEY_DATA_INDEXES.has(dataIndex)) {
      return {
        customRender: ({ text }: { text: string }) => formatAmount(text),
      };
    }

    if (dataIndex === 'amountToken' || isDecimal) {
      return {
        customRender: ({ text }: { text: string }) => formatDecimal(text),
      };
    }

    if (isLink) {
      return {
        customRender: ({ text }) => <a onClick={() => copy(text)}>{text}</a>,
      };
    }

    if (isLongText) {
      return {
        customRender: ({ text }) => <a onClick={() => copy(text)}>{formatLongText(text)}</a>,
      };
    }

    return null;
  };

  return columns.map((item) => {
    const {
      statusType: _statusType,
      isLink: _isLink,
      isLongText: _isLongText,
      isDecimal: _isDecimal,
      isMoney: _isMoney,
      ...column
    } = item;

    return {
      align: 'center' as const,
      ...column,
      ...getCustomProps(item),
    };
  });
}

export const useOffsetTable = (options: {
  defaultSearchParams?: Record<string, unknown>;
  columns: TableColumnProps[];
  api: (params: Record<string, unknown>) => Promise<{
    items: unknown[];
    total: number;
    page?: number;
    pageSize?: number;
  }>;
  formatter?: (item: unknown) => unknown;
  rowKey?: string;
  defaultPageSize?: number;
}) => {
  const {
    defaultSearchParams = {},
    columns,
    api,
    formatter = (item) => item,
    rowKey = 'id',
    defaultPageSize = 20,
  } = options;

  const dataSource = ref<unknown[]>([]);
  const loading = ref(false);
  const pagination = ref({
    current: 1,
    pageSize: defaultPageSize,
    total: 0,
    showTotal: (total: number) => `共 ${total} 条`,
    showSizeChanger: true,
  });

  const formattedColumns = formatColumns(columns);
  const searchParams = ref({ ...defaultSearchParams });

  const scroll = {
    x: formattedColumns.reduce((acc, item) => acc + Number(item.width || 120), 0),
  };

  const fetchList = async () => {
    loading.value = true;

    try {
      const res = await api({
        ...searchParams.value,
        page: pagination.value.current,
        pageSize: pagination.value.pageSize,
      });

      dataSource.value = (res.items || []).map(formatter);
      pagination.value.total = res.total || 0;
      if (res.page) pagination.value.current = res.page;
      if (res.pageSize) pagination.value.pageSize = res.pageSize;
    } finally {
      loading.value = false;
    }
  };

  const handleChangeTable = (page: { current?: number; pageSize?: number }) => {
    pagination.value.current = page.current || 1;
    pagination.value.pageSize = page.pageSize || defaultPageSize;
    fetchList();
  };

  const handleSearch = () => {
    pagination.value.current = 1;
    fetchList();
  };

  const handleReset = () => {
    Object.assign(searchParams.value, defaultSearchParams);
    handleSearch();
  };

  onMounted(fetchList);

  const tableProps = computed(() => ({
    dataSource: dataSource.value,
    columns: formattedColumns,
    scroll,
    loading: loading.value,
    pagination: pagination.value,
    onChange: handleChangeTable,
    rowKey,
  }));

  return {
    tableProps,
    searchParams,
    handleSearch,
    handleReset,
    fetchList,
  };
};

export const useListTable = (options: {
  defaultSearchParams?: Record<string, unknown>;
  columns: TableColumnProps[];
  api: (params: Record<string, unknown>) => Promise<unknown[]>;
  formatter?: (item: unknown) => unknown;
  rowKey?: string;
}) => {
  const {
    defaultSearchParams = {},
    columns,
    api,
    formatter = (item) => item,
    rowKey = 'id',
  } = options;

  const dataSource = ref<unknown[]>([]);
  const loading = ref(false);
  const formattedColumns = formatColumns(columns);
  const searchParams = ref({ ...defaultSearchParams });

  const scroll = {
    x: formattedColumns.reduce((acc, item) => acc + Number(item.width || 120), 0),
  };

  const fetchList = async () => {
    loading.value = true;

    try {
      const list = await api(searchParams.value);
      dataSource.value = (list || []).map(formatter);
    } finally {
      loading.value = false;
    }
  };

  const handleSearch = () => {
    fetchList();
  };

  const handleReset = () => {
    Object.assign(searchParams.value, defaultSearchParams);
    handleSearch();
  };

  onMounted(fetchList);

  const tableProps = computed(() => ({
    dataSource: dataSource.value,
    columns: formattedColumns,
    scroll,
    loading: loading.value,
    pagination: false as const,
    rowKey,
  }));

  return {
    tableProps,
    searchParams,
    handleSearch,
    handleReset,
    fetchList,
  };
};
