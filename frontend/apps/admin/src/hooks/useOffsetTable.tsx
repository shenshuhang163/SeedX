import dayjs from 'dayjs';
import { computed, onMounted, ref } from 'vue';

type ColumnProps = {
  title: string;
  dataIndex: string;
  width?: number;
  fixed?: string;
  isLink?: boolean;
};

function formatColumns(columns: ColumnProps[]) {
  const getCustomProps = ({ dataIndex }: ColumnProps) => {
    if (
      ['created_at', 'updated_at', 'createdAt', 'updatedAt', 'blockTime', 'publishedAt'].includes(
        dataIndex,
      )
    ) {
      return {
        customRender: ({ text }: { text: string }) =>
          text ? dayjs(text).format('YYYY-MM-DD HH:mm:ss') : '-',
      };
    }

    return null;
  };

  return columns.map((item) => ({
    align: 'center' as const,
    ...getCustomProps(item),
    ...item,
  }));
}

export const useOffsetTable = (options: {
  defaultSearchParams?: Record<string, unknown>;
  columns: ColumnProps[];
  api: (params: Record<string, unknown>) => Promise<{ items: unknown[]; total: number }>;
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
      const offset = (pagination.value.current - 1) * pagination.value.pageSize;
      const res = await api({
        ...searchParams.value,
        limit: pagination.value.pageSize,
        offset,
      });

      dataSource.value = (res.items || []).map(formatter);
      pagination.value.total = res.total || 0;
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
  columns: ColumnProps[];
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
