import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Layout,
  Menu,
  Modal,
  Popconfirm,
  Progress,
  Segmented,
  Select,
  Space,
  Spin,
  Statistic,
  Switch,
  Table,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import {
  AuditOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ContactsOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EyeOutlined,
  FileSearchOutlined,
  InfoCircleOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  ShopOutlined,
  StopOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'

const { Header, Sider, Content } = Layout
const { Title, Text, Paragraph, Link } = Typography

type PageKey = 'overview' | 'tasks' | 'products' | 'suppliers' | 'audit' | 'platforms'

interface Dashboard {
  task_total: number
  task_running: number
  task_attention: number
  product_total: number
  supplier_total: number
  contact_total: number
  verified_factory_total: number
}

interface TaskItem {
  id: number
  name: string
  platform: string
  adapter_kind: string
  keyword: string
  category?: string
  region?: string
  min_sales?: number
  min_price?: number
  max_price?: number
  factory_only: boolean
  max_items: number
  min_interval_seconds: number
  schedule_mode: string
  status: string
  progress_current: number
  progress_total: number
  products_found: number
  suppliers_found: number
  contacts_found: number
  error_message?: string
  created_at: string
  updated_at: string
}

interface Contact {
  id: number
  contact_type: string
  masked_value: string
  visibility: string
  is_personal: boolean
  source_url: string
  observed_at: string
}

interface Supplier {
  id: number
  platform: string
  external_id: string
  name: string
  source_url: string
  region?: string
  factory_status: string
  factory_evidence?: string
  business_scope?: string
  address?: string
  years_active?: string
  contact_status: string
  observed_at: string
  contacts: Contact[]
  product_count: number
}

interface Product {
  id: number
  platform: string
  external_id: string
  title: string
  image_url?: string
  source_url: string
  price_display?: string
  sales_display?: string
  category?: string
  specifications?: string
  minimum_order?: string
  ship_from?: string
  observed_at: string
  suppliers: Supplier[]
}

interface Platform {
  key: string
  name: string
  adapter_kind: string
  ready: boolean
  description: string
  setup_url?: string
  action_label?: string
}

interface LoginStatus {
  platform: string
  state: 'idle' | 'starting' | 'waiting_for_user' | 'saved' | 'closed_unverified' | 'failed' | 'unknown'
  message: string
  pid?: number
  updated_at?: string
}

interface TaskLog {
  id: number
  level: string
  message: string
  created_at: string
}

interface AuditEntry {
  id: number
  operator: string
  action: string
  entity_type: string
  entity_id?: number
  detail_json?: string
  created_at: string
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.detail || `请求失败（${response.status}）`)
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

function useLoad<T>(path: string, refresh = 0) {
  const [data, setData] = useState<T>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api<T>(path))
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [path])
  useEffect(() => void load(), [load, refresh])
  return { data, loading, error, reload: load }
}

const statusMeta: Record<string, { text: string; color: string }> = {
  draft: { text: '草稿', color: 'default' },
  pending: { text: '排队中', color: 'processing' },
  running: { text: '执行中', color: 'blue' },
  scheduled: { text: '已调度', color: 'cyan' },
  paused: { text: '已暂停', color: 'orange' },
  completed: { text: '已完成', color: 'green' },
  cancelled: { text: '已取消', color: 'default' },
  waiting_for_login: { text: '等待登录', color: 'gold' },
  blocked: { text: '安全停机', color: 'volcano' },
  failed: { text: '失败', color: 'red' },
  partial: { text: '部分完成', color: 'orange' },
}

function StatusTag({ status }: { status: string }) {
  const meta = statusMeta[status] || { text: status, color: 'default' }
  return <Tag color={meta.color}>{meta.text}</Tag>
}

function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Alert
      type="error"
      showIcon
      message="数据暂时无法加载"
      description={message}
      action={<Button onClick={retry}>重试</Button>}
    />
  )
}

function SectionHeader({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="section-header">
      <div>
        <Title level={2}>{title}</Title>
        <Text type="secondary">{description}</Text>
      </div>
      {action}
    </div>
  )
}

function Overview({ navigate, refresh }: { navigate: (key: PageKey) => void; refresh: number }) {
  const dashboard = useLoad<Dashboard>('/api/dashboard', refresh)
  const tasks = useLoad<TaskItem[]>('/api/tasks', refresh)
  if (dashboard.error) return <ErrorState message={dashboard.error} retry={dashboard.reload} />
  if (!dashboard.data) return <Spin size="large" />
  const d = dashboard.data
  const cards = [
    { label: '商品记录', value: d.product_total, icon: <DatabaseOutlined />, tone: 'blue' },
    { label: '供应商', value: d.supplier_total, icon: <ShopOutlined />, tone: 'green' },
    { label: '公开联系方式', value: d.contact_total, icon: <ContactsOutlined />, tone: 'violet' },
    { label: '平台认证工厂', value: d.verified_factory_total, icon: <SafetyCertificateOutlined />, tone: 'amber' },
  ]
  return (
    <>
      <SectionHeader
        title="运营概览"
        description="查看任务进度、数据产出与需要人工介入的事项"
        action={<Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('tasks')}>新建任务</Button>}
      />
      <div className="metric-grid">
        {cards.map((card) => (
          <Card key={card.label} className="metric-card" bordered={false}>
            <div className={`metric-icon ${card.tone}`}>{card.icon}</div>
            <Statistic title={card.label} value={card.value} />
          </Card>
        ))}
      </div>
      <div className="overview-grid">
        <Card title="任务健康度" bordered={false}>
          <div className="health-grid">
            <Statistic title="全部任务" value={d.task_total} />
            <Statistic title="正在执行" value={d.task_running} valueStyle={{ color: '#1769e0' }} />
            <Statistic title="需要处理" value={d.task_attention} valueStyle={{ color: d.task_attention ? '#d92d20' : '#039855' }} />
          </div>
          <Alert
            className="compliance-note"
            type="info"
            showIcon
            message="合规边界已启用"
            description="1688 采用半自动浏览器模式：你手动登录和验证，程序只按正常页面访问读取可见 DOM；遇到频控会等待你处理或安全停机。"
          />
        </Card>
        <Card title="最近任务" extra={<Button type="link" onClick={() => navigate('tasks')}>查看全部</Button>} bordered={false}>
          {tasks.loading ? <Spin /> : !tasks.data?.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有任务" /> : (
            <div className="recent-list">
              {tasks.data.slice(0, 5).map((task) => (
                <div className="recent-row" key={task.id}>
                  <div className="recent-main">
                    <Text strong ellipsis>{task.name}</Text>
                    <Text type="secondary">{task.keyword} · {dayjs(task.updated_at).format('MM-DD HH:mm')}</Text>
                  </div>
                  <StatusTag status={task.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  )
}

function CreateTaskDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: () => void
}) {
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const platforms = useLoad<Platform[]>('/api/platforms')
  const submit = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      await api('/api/tasks', { method: 'POST', body: JSON.stringify(values) })
      message.success(values.run_now ? '任务已加入执行队列' : '任务草稿已保存')
      form.resetFields()
      onCreated()
      onClose()
    } catch (err) {
      if (err instanceof Error) message.error(err.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Drawer
      title="新建采集任务"
      width={560}
      open={open}
      onClose={onClose}
      extra={<Button type="primary" loading={saving} onClick={submit}>保存任务</Button>}
    >
      <Alert
        type="info"
        showIcon
        message="1688 使用半自动浏览器读取"
        description="不需要 AK。你负责登录和验证码，程序复用本机登录状态，按任务条件打开正常页面并读取页面已经展示的商品、供应商和联系方式。"
      />
      <Form
        form={form}
        layout="vertical"
        className="task-form"
        initialValues={{
          platform: '1688',
          adapter_kind: 'generic_browser',
          max_items: 20,
          min_interval_seconds: 10,
          schedule_mode: 'manual',
          factory_only: false,
          run_now: true,
        }}
      >
        <Form.Item label="任务名称" name="name" rules={[{ required: true, min: 2 }]}>
          <Input placeholder="例：东阳实木供货商初筛" />
        </Form.Item>
        <Form.Item label="数据平台" name="platform" rules={[{ required: true }]}>
          <Select
            loading={platforms.loading}
            options={(platforms.data || []).map((p) => ({
              value: p.key,
              label: `${p.name}${p.ready ? '' : '（待配置）'}`,
              disabled: !p.ready,
            }))}
            onChange={(key) => {
              const selected = platforms.data?.find((p) => p.key === key)
              form.setFieldValue('adapter_kind', selected?.adapter_kind || 'demo')
            }}
          />
        </Form.Item>
        <Form.Item name="adapter_kind" hidden><Input /></Form.Item>
        <Form.Item label="商品关键词" name="keyword" rules={[{ required: true }]}>
          <Input prefix={<SearchOutlined />} placeholder="例：红木供桌、实木茶台" />
        </Form.Item>
        <div className="form-grid">
          <Form.Item label="分类/1688类目ID（可选）" name="category"><Input placeholder="例：123456" /></Form.Item>
          <Form.Item label="地区（可选）" name="region"><Input placeholder="浙江" /></Form.Item>
          <Form.Item label="最低销量" name="min_sales"><InputNumber min={0} className="full-width" /></Form.Item>
          <Form.Item label="最大读取数" name="max_items" rules={[{ required: true }]}><InputNumber min={1} max={500} className="full-width" /></Form.Item>
          <Form.Item label="最低价格" name="min_price"><InputNumber min={0} prefix="¥" className="full-width" /></Form.Item>
          <Form.Item label="最高价格" name="max_price"><InputNumber min={0} prefix="¥" className="full-width" /></Form.Item>
        </div>
        <Form.Item label="最短页面间隔（秒）" name="min_interval_seconds" tooltip="两次正常页面跳转之间的最短等待；建议先保持 8–15 秒，出现验证时由你手动处理">
          <InputNumber min={1} max={300} className="full-width" />
        </Form.Item>
        <div className="form-grid">
          <Form.Item label="执行频率" name="schedule_mode">
            <Segmented block options={[{ label: '手动', value: 'manual' }, { label: '每日', value: 'daily' }]} />
          </Form.Item>
          <Form.Item label="仅保留平台认证工厂" name="factory_only" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Form.Item label="保存后立即执行" name="run_now" valuePropName="checked"><Switch /></Form.Item>
      </Form>
    </Drawer>
  )
}

function TaskLogsDrawer({ task, onClose }: { task?: TaskItem; onClose: () => void }) {
  const logs = useLoad<TaskLog[]>(task ? `/api/tasks/${task.id}/logs` : '/api/tasks/0/logs')
  return (
    <Drawer title={task ? `执行记录 · ${task.name}` : '执行记录'} width={560} open={!!task} onClose={onClose}>
      {task?.error_message && <Alert className="drawer-alert" type="warning" showIcon message="最近一次执行信息" description={task.error_message} />}
      {logs.loading ? <Spin /> : logs.error ? <ErrorState message={logs.error} retry={logs.reload} /> : !logs.data?.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无执行记录" />
      ) : (
        <Timeline
          items={logs.data.map((log) => ({
            color: log.level === 'error' ? 'red' : log.level === 'warning' ? 'orange' : 'blue',
            children: <div><Text>{log.message}</Text><br /><Text type="secondary" className="timestamp">{dayjs(log.created_at).format('YYYY-MM-DD HH:mm:ss')}</Text></div>,
          }))}
        />
      )}
    </Drawer>
  )
}

function Tasks({ refresh, bump }: { refresh: number; bump: () => void }) {
  const { message } = AntApp.useApp()
  const [createOpen, setCreateOpen] = useState(false)
  const [logTask, setLogTask] = useState<TaskItem>()
  const tasks = useLoad<TaskItem[]>('/api/tasks', refresh)
  const action = async (task: TaskItem, name: string) => {
    try {
      await api(`/api/tasks/${task.id}/${name}`, { method: 'POST' })
      message.success('任务状态已更新')
      bump()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败')
    }
  }
  const remove = async (task: TaskItem) => {
    try {
      await api(`/api/tasks/${task.id}`, { method: 'DELETE' })
      message.success('任务已删除')
      bump()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除失败')
    }
  }
  const columns: ColumnsType<TaskItem> = [
    {
      title: '任务', dataIndex: 'name', width: 270,
      render: (_, item) => <div className="cell-stack"><Text strong>{item.name}</Text><Text type="secondary">{item.keyword} · {item.platform}</Text></div>,
    },
    { title: '状态', dataIndex: 'status', width: 110, render: (value) => <StatusTag status={value} /> },
    {
      title: '进度', width: 190,
      render: (_, item) => <div className="progress-cell"><Progress percent={item.progress_total ? Math.round(item.progress_current / item.progress_total * 100) : 0} size="small" /><Text type="secondary">{item.progress_current}/{item.progress_total || item.max_items}</Text></div>,
    },
    {
      title: '产出', width: 160,
      render: (_, item) => <div className="cell-stack"><Text>{item.products_found} 商品 · {item.suppliers_found} 供应商</Text><Text type="secondary">{item.contacts_found} 条联系方式</Text></div>,
    },
    { title: '更新时间', width: 145, render: (_, item) => dayjs(item.updated_at).format('MM-DD HH:mm') },
    {
      title: '操作', fixed: 'right', width: 210,
      render: (_, item) => (
        <Space size={2}>
          {['draft', 'completed', 'failed', 'blocked', 'waiting_for_login', 'cancelled'].includes(item.status) && <Tooltip title="执行"><Button type="text" aria-label="执行任务" icon={<PlayCircleOutlined />} onClick={() => action(item, 'start')} /></Tooltip>}
          {item.status === 'running' && <Tooltip title="暂停"><Button type="text" aria-label="暂停任务" icon={<PauseCircleOutlined />} onClick={() => action(item, 'pause')} /></Tooltip>}
          {item.status === 'paused' && <Tooltip title="恢复"><Button type="text" aria-label="恢复任务" icon={<PlayCircleOutlined />} onClick={() => action(item, 'resume')} /></Tooltip>}
          {['running', 'pending'].includes(item.status) && <Tooltip title="取消"><Button type="text" danger aria-label="取消任务" icon={<StopOutlined />} onClick={() => action(item, 'cancel')} /></Tooltip>}
          <Tooltip title="执行记录"><Button type="text" aria-label="查看执行记录" icon={<FileSearchOutlined />} onClick={() => setLogTask(item)} /></Tooltip>
          <Popconfirm title="删除这个任务？" description="已采集的商品与供应商记录会保留。" onConfirm={() => remove(item)} disabled={item.status === 'running'}>
            <Tooltip title={item.status === 'running' ? '运行中不可删除' : '删除'}><Button type="text" danger disabled={item.status === 'running'} aria-label="删除任务" icon={<DeleteOutlined />} /></Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ]
  return (
    <>
      <SectionHeader title="采集任务" description="定义筛选条件，控制执行节奏，并查看每次运行的完整记录" action={<Space><Button icon={<ReloadOutlined />} onClick={bump}>刷新</Button><Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>新建任务</Button></Space>} />
      {tasks.error ? <ErrorState message={tasks.error} retry={tasks.reload} /> : (
        <Card bordered={false} className="table-card">
          <Table rowKey="id" columns={columns} dataSource={tasks.data || []} loading={tasks.loading} scroll={{ x: 1100 }} pagination={{ pageSize: 12, showSizeChanger: false }} locale={{ emptyText: <Empty description="还没有任务，先创建一个离线演示任务" /> }} />
        </Card>
      )}
      <CreateTaskDrawer open={createOpen} onClose={() => setCreateOpen(false)} onCreated={bump} />
      <TaskLogsDrawer task={logTask} onClose={() => setLogTask(undefined)} />
    </>
  )
}

function Products({ refresh }: { refresh: number }) {
  const [query, setQuery] = useState('')
  const products = useLoad<Product[]>(`/api/products?limit=200${query ? `&query=${encodeURIComponent(query)}` : ''}`, refresh)
  const columns: ColumnsType<Product> = [
    {
      title: '商品', width: 390,
      render: (_, item) => <div className="product-cell"><img src={item.image_url || ''} alt="" /><div className="cell-stack"><Link href={item.source_url} target="_blank" rel="noreferrer">{item.title}</Link><Text type="secondary">{item.category || '未分类'} · {item.ship_from || '地区未展示'}</Text></div></div>,
    },
    { title: '价格', dataIndex: 'price_display', width: 120, render: (v) => v || <Text type="secondary">未展示</Text> },
    { title: '销量', dataIndex: 'sales_display', width: 120, render: (v) => v || <Text type="secondary">未展示</Text> },
    {
      title: '供应商', width: 260,
      render: (_, item) => item.suppliers.length ? <div className="cell-stack">{item.suppliers.map((s) => <Text key={s.id}>{s.name}</Text>)}</div> : <Text type="secondary">页面未展示</Text>,
    },
    { title: '起订/规格', width: 220, render: (_, item) => <div className="cell-stack"><Text>{item.minimum_order || '未展示起订量'}</Text><Text type="secondary" ellipsis>{item.specifications || '未展示规格'}</Text></div> },
    { title: '采集时间', width: 150, render: (_, item) => dayjs(item.observed_at).format('MM-DD HH:mm') },
  ]
  return (
    <>
      <SectionHeader title="商品库" description="商品信息与供应商关系均保留原始页面链接和采集时间" action={<Input.Search allowClear placeholder="搜索商品标题" onSearch={setQuery} style={{ width: 280 }} />} />
      {products.error ? <ErrorState message={products.error} retry={products.reload} /> : <Card bordered={false} className="table-card"><Table rowKey="id" columns={columns} dataSource={products.data || []} loading={products.loading} scroll={{ x: 1260 }} pagination={{ pageSize: 12 }} locale={{ emptyText: <Empty description="暂无商品数据" /> }} /></Card>}
    </>
  )
}

function SupplierDrawer({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const { message } = AntApp.useApp()
  const [revealed, setRevealed] = useState<Record<number, string>>({})
  const [current, setCurrent] = useState<Supplier>()
  const [contactOpen, setContactOpen] = useState(false)
  const [contactSaving, setContactSaving] = useState(false)
  const [contactForm] = Form.useForm()
  useEffect(() => { setRevealed({}); setCurrent(supplier) }, [supplier])
  const reveal = async (contact: Contact) => {
    try {
      const result = await api<{ value: string }>(`/api/contacts/${contact.id}/reveal`, {
        method: 'POST',
        body: JSON.stringify({ operator: 'local-operator', reason: '采购询价' }),
      })
      setRevealed((current) => ({ ...current, [contact.id]: result.value }))
      message.success('已显示并写入审计记录')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '读取失败')
    }
  }
  const saveContact = async () => {
    if (!current) return
    try {
      const values = await contactForm.validateFields()
      setContactSaving(true)
      await api(`/api/suppliers/${current.id}/contacts`, {
        method: 'POST',
        body: JSON.stringify({ ...values, source_url: current.source_url, operator: 'local-operator', reason: '采购人员从1688店铺页面人工登记' }),
      })
      setCurrent(await api<Supplier>(`/api/suppliers/${current.id}`))
      contactForm.resetFields()
      setContactOpen(false)
      message.success('已脱敏保存并写入审计记录')
    } catch (err) {
      if (err instanceof Error) message.error(err.message)
    } finally {
      setContactSaving(false)
    }
  }
  return (
    <Drawer title="供应商详情" width={620} open={!!supplier} onClose={onClose}>
      {current && <>
        <div className="supplier-heading"><div><Title level={3}>{current.name}</Title><Space><FactoryTag status={current.factory_status} /><Tag>{current.region || '地区未展示'}</Tag></Space></div><Button href={current.source_url} target="_blank">查看店铺来源</Button></div>
        <Descriptions column={1} bordered size="small" className="supplier-desc" items={[
          { key: 'scope', label: '经营范围', children: current.business_scope || '当前页面未展示' },
          { key: 'address', label: '地址', children: current.address || '当前页面未展示' },
          { key: 'years', label: '经营年限', children: current.years_active || '当前页面未展示' },
          { key: 'evidence', label: '工厂依据', children: current.factory_evidence || '当前页面未展示可核验标记' },
          { key: 'observed', label: '最近采集', children: dayjs(current.observed_at).format('YYYY-MM-DD HH:mm:ss') },
        ]} />
        <div className="subsection-title"><div><Title level={4}>已授权联系方式</Title><Text type="secondary">人工登记与点击查看都会写入本机审计日志</Text></div><Button type="primary" ghost onClick={() => setContactOpen(true)}>登记联系方式</Button></div>
        {!current.contacts.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前已访问页面没有公开展示联系方式；可打开来源页人工核对后登记" /> : current.contacts.map((contact) => (
          <div className="contact-row" key={contact.id}>
            <div className="cell-stack"><Space><Text strong>{contact.contact_type}</Text>{contact.is_personal && <Tag color="orange">可能为个人信息</Tag>}</Space><Text>{revealed[contact.id] || contact.masked_value}</Text><Link href={contact.source_url} target="_blank" rel="noreferrer">来源页面</Link></div>
            {!revealed[contact.id] && <Button icon={<EyeOutlined />} onClick={() => reveal(contact)}>查看</Button>}
          </div>
        ))}
        <Modal title="登记已获授权联系方式" open={contactOpen} okText="脱敏保存" cancelText="取消" confirmLoading={contactSaving} onOk={saveContact} onCancel={() => setContactOpen(false)} destroyOnHidden>
          <Alert type="info" showIcon message="只登记正常页面中已向你展示、且确有采购用途的信息" description="请先点击“查看店铺来源”人工确认。系统不会自动读取页面联系方式。" />
          <Form form={contactForm} layout="vertical" style={{ marginTop: 20 }} initialValues={{ contact_type: 'business_phone', is_personal: false }}>
            <Form.Item label="类型" name="contact_type" rules={[{ required: true }]}><Select options={[{ value: 'business_phone', label: '业务电话' }, { value: 'business_email', label: '业务邮箱' }, { value: 'aliwangwang', label: '阿里旺旺' }, { value: 'wechat', label: '微信' }, { value: 'other', label: '其他' }]} /></Form.Item>
            <Form.Item label="联系方式" name="value" rules={[{ required: true, min: 2 }]}><Input placeholder="输入页面中已展示的信息" /></Form.Item>
            <Form.Item label="可能属于个人信息" name="is_personal" valuePropName="checked"><Switch /></Form.Item>
          </Form>
        </Modal>
      </>}
    </Drawer>
  )
}

function FactoryTag({ status }: { status: string }) {
  if (status === 'platform_verified') return <Tag color="green" icon={<CheckCircleOutlined />}>平台认证工厂</Tag>
  if (status === 'merchant_claimed') return <Tag color="gold" icon={<InfoCircleOutlined />}>商家自述</Tag>
  return <Tag icon={<InfoCircleOutlined />}>未确认</Tag>
}

function Suppliers({ refresh }: { refresh: number }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string>()
  const [selected, setSelected] = useState<Supplier>()
  const suppliers = useLoad<Supplier[]>(`/api/suppliers?limit=200${query ? `&query=${encodeURIComponent(query)}` : ''}${status ? `&factory_status=${status}` : ''}`, refresh)
  const columns: ColumnsType<Supplier> = [
    { title: '供应商', width: 300, render: (_, item) => <div className="cell-stack"><Button type="link" className="table-link" onClick={() => setSelected(item)}>{item.name}</Button><Text type="secondary">{item.region || '地区未展示'} · {item.years_active || '年限未展示'}</Text></div> },
    { title: '工厂判断', width: 170, render: (_, item) => <FactoryTag status={item.factory_status} /> },
    { title: '关联商品', dataIndex: 'product_count', width: 100, render: (v) => `${v} 个` },
    { title: '联系方式', width: 180, render: (_, item) => item.contacts.length ? <Badge status="success" text={`${item.contacts.length} 条页面信息`} /> : <Badge status="default" text="当前页面未展示" /> },
    { title: '经营范围', dataIndex: 'business_scope', ellipsis: true, width: 300, render: (v) => v || '未展示' },
    { title: '更新时间', width: 150, render: (_, item) => dayjs(item.observed_at).format('MM-DD HH:mm') },
    { title: '', fixed: 'right', width: 60, render: (_, item) => <Button type="text" aria-label="查看供应商" icon={<EyeOutlined />} onClick={() => setSelected(item)} /> },
  ]
  return (
    <>
      <SectionHeader title="供应商库" description="工厂身份按证据分级，不把商家自述当作已核验事实" action={<Space wrap><Select allowClear placeholder="工厂状态" style={{ width: 170 }} onChange={setStatus} options={[{ value: 'platform_verified', label: '平台认证工厂' }, { value: 'merchant_claimed', label: '商家自述' }, { value: 'unknown', label: '未确认' }]} /><Input.Search allowClear placeholder="名称或地区" onSearch={setQuery} style={{ width: 240 }} /></Space>} />
      {suppliers.error ? <ErrorState message={suppliers.error} retry={suppliers.reload} /> : <Card bordered={false} className="table-card"><Table rowKey="id" columns={columns} dataSource={suppliers.data || []} loading={suppliers.loading} scroll={{ x: 1200 }} pagination={{ pageSize: 12 }} locale={{ emptyText: <Empty description="暂无供应商数据" /> }} /></Card>}
      <SupplierDrawer supplier={selected} onClose={() => setSelected(undefined)} />
    </>
  )
}

function AuditPage({ refresh }: { refresh: number }) {
  const audit = useLoad<AuditEntry[]>('/api/audit?limit=300', refresh)
  const columns: ColumnsType<AuditEntry> = [
    { title: '时间', width: 180, render: (_, item) => dayjs(item.created_at).format('YYYY-MM-DD HH:mm:ss') },
    { title: '操作人', dataIndex: 'operator', width: 150 },
    { title: '动作', dataIndex: 'action', width: 190, render: (v) => <Tag>{v}</Tag> },
    { title: '对象', width: 180, render: (_, item) => `${item.entity_type}${item.entity_id ? ` #${item.entity_id}` : ''}` },
    { title: '说明', dataIndex: 'detail_json', ellipsis: true, render: (v) => v || '—' },
  ]
  return (
    <><SectionHeader title="审计记录" description="任务操作和联系方式查看均在本机留痕" />{audit.error ? <ErrorState message={audit.error} retry={audit.reload} /> : <Card bordered={false} className="table-card"><Table rowKey="id" columns={columns} dataSource={audit.data || []} loading={audit.loading} pagination={{ pageSize: 15 }} /></Card>}</>
  )
}

function Platforms() {
  const { message } = AntApp.useApp()
  const platforms = useLoad<Platform[]>('/api/platforms')
  const [loginStates, setLoginStates] = useState<Record<string, LoginStatus>>({})
  const refreshLoginStates = useCallback(async () => {
    const browserPlatforms = (platforms.data || []).filter((item) => item.adapter_kind === 'generic_browser')
    const results = await Promise.all(browserPlatforms.map(async (item) => {
      try {
        return await api<LoginStatus>(`/api/platforms/${item.key}/login-status`)
      } catch {
        return undefined
      }
    }))
    setLoginStates((current) => {
      const next = { ...current }
      results.forEach((result) => { if (result) next[result.platform] = result })
      return next
    })
  }, [platforms.data])
  useEffect(() => {
    refreshLoginStates()
    const timer = window.setInterval(refreshLoginStates, 2000)
    return () => window.clearInterval(timer)
  }, [refreshLoginStates])
  const openLogin = async (platform: Platform) => {
    try {
      const status = await api<LoginStatus>(`/api/platforms/${platform.key}/open-login`, { method: 'POST' })
      setLoginStates((current) => ({ ...current, [platform.key]: status }))
      message.success('登录浏览器正在打开；请手动登录/验证，完成后关闭整个浏览器窗口')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '无法打开登录窗口')
    }
  }
  return (
    <>
      <SectionHeader title="平台接入" description="半自动 RPA：你负责登录与验证，程序负责正常页面跳转和可见 DOM 读取" />
      <Alert type="warning" showIcon message="仅读取你有权访问且页面已展示的信息" description="程序不破解验证码、不调用隐藏接口、不绕过访问控制，也不自动发送消息。若平台规则或你的账号权限不允许批量读取，应停止使用相应任务。" />
      <div className="platform-grid">
        {(platforms.data || []).map((platform) => {
          const loginStatus = loginStates[platform.key]
          const loginBusy = loginStatus?.state === 'starting' || loginStatus?.state === 'waiting_for_user'
          return <Card key={platform.key} bordered={false} className="platform-card">
            <Flex justify="space-between" align="start" gap={16}>
              <div><div className="platform-icon">{platform.adapter_kind === 'demo' ? <DatabaseOutlined /> : <ShopOutlined />}</div><Title level={4}>{platform.name}</Title><Paragraph type="secondary">{platform.description}</Paragraph></div>
              <Tag color={platform.ready ? 'green' : 'default'}>{platform.ready ? '可用' : '待配置'}</Tag>
            </Flex>
            {loginStatus && platform.adapter_kind === 'generic_browser' && <Paragraph className={`login-status ${loginStatus.state}`} type={loginStatus.state === 'failed' ? 'danger' : 'secondary'}>{loginStatus.message}</Paragraph>}
            <Button block loading={loginStatus?.state === 'starting'} disabled={platform.adapter_kind === 'demo' || !platform.ready || loginBusy} icon={<PlayCircleOutlined />} onClick={() => openLogin(platform)}>{loginBusy ? '登录窗口已打开' : platform.action_label || (platform.adapter_kind === 'demo' ? '无需配置' : '打开登录/验证窗口')}</Button>
          </Card>
        })}
      </div>
      <Card bordered={false} title="1688 使用顺序" className="checklist-card">
        <div className="checklist"><p><CheckCircleOutlined /> 点击“打开登录/验证窗口”</p><p><CheckCircleOutlined /> 你在浏览器中手动登录并完成验证码</p><p><CheckCircleOutlined /> 登录成功后关闭整个浏览器窗口，状态保存在本机</p><p><CheckCircleOutlined /> 新建 1688 任务，填写关键词、销量、价格和数量</p><p><CheckCircleOutlined /> 执行中若再次验证，直接在弹出的浏览器里手动处理</p><p><CloseCircleOutlined /> 不破解验证、不读隐藏接口、不绕过访问控制</p></div>
      </Card>
    </>
  )
}

function Shell() {
  const [collapsed, setCollapsed] = useState(false)
  const [page, setPage] = useState<PageKey>(() => (location.hash.slice(1) as PageKey) || 'overview')
  const [refresh, setRefresh] = useState(0)
  const [online, setOnline] = useState<boolean>()
  const bump = () => setRefresh((n) => n + 1)
  const navigate = (key: PageKey) => { setPage(key); location.hash = key }
  useEffect(() => {
    const timer = window.setInterval(() => {
      api('/api/health').then(() => setOnline(true)).catch(() => setOnline(false))
      if (page === 'overview' || page === 'tasks') bump()
    }, 4000)
    api('/api/health').then(() => setOnline(true)).catch(() => setOnline(false))
    return () => window.clearInterval(timer)
  }, [page])
  const pageTitle = useMemo(() => ({ overview: '运营概览', tasks: '采集任务', products: '商品库', suppliers: '供应商库', audit: '审计记录', platforms: '平台接入' })[page], [page])
  const content = {
    overview: <Overview navigate={navigate} refresh={refresh} />,
    tasks: <Tasks refresh={refresh} bump={bump} />,
    products: <Products refresh={refresh} />,
    suppliers: <Suppliers refresh={refresh} />,
    audit: <AuditPage refresh={refresh} />,
    platforms: <Platforms />,
  }[page]
  return (
    <Layout className="app-layout">
      <Sider width={248} collapsedWidth={76} collapsed={collapsed} theme="light" className="app-sider">
        <div className="brand"><div className="brand-mark"><SearchOutlined /></div>{!collapsed && <div><strong>SupplyScope</strong><span>供应商信息台</span></div>}</div>
        <Menu selectedKeys={[page]} mode="inline" onClick={({ key }) => navigate(key as PageKey)} items={[
          { key: 'overview', icon: <DashboardOutlined />, label: '运营概览' },
          { key: 'tasks', icon: <SyncOutlined />, label: '采集任务' },
          { key: 'products', icon: <DatabaseOutlined />, label: '商品库' },
          { key: 'suppliers', icon: <ShopOutlined />, label: '供应商库' },
          { type: 'divider' },
          { key: 'audit', icon: <AuditOutlined />, label: '审计记录' },
          { key: 'platforms', icon: <SettingOutlined />, label: '平台接入' },
        ]} />
        {!collapsed && <div className="sider-boundary"><SafetyCertificateOutlined /><div><Text strong>半自动 RPA</Text><Text type="secondary">你负责验证 · 程序读可见 DOM</Text></div></div>}
      </Sider>
      <Layout>
        <Header className="app-header">
          <Space><Button type="text" aria-label={collapsed ? '展开菜单' : '收起菜单'} icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={() => setCollapsed(!collapsed)} /><Text strong>{pageTitle}</Text></Space>
          <Space><Badge status={online === undefined ? 'default' : online ? 'success' : 'error'} text={online === undefined ? '检测中' : online ? '服务正常' : '服务离线'} /><Button icon={<ReloadOutlined />} onClick={bump}>刷新</Button></Space>
        </Header>
        <Content className="app-content">{content}</Content>
      </Layout>
    </Layout>
  )
}

export default function App() {
  return <AntApp><Shell /></AntApp>
}
