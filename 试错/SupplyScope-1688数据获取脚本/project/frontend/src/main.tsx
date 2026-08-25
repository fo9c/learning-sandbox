import React from 'react'
import ReactDOM from 'react-dom/client'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#1769e0',
          colorText: '#172033',
          colorTextSecondary: '#667085',
          colorBgLayout: '#f5f7fa',
          borderRadius: 8,
          fontFamily: "Inter, 'PingFang SC', 'Microsoft YaHei', sans-serif",
          controlHeight: 40,
        },
        components: {
          Button: { primaryShadow: 'none' },
          Table: { headerBg: '#f8fafc', headerColor: '#475467' },
          Menu: { itemBorderRadius: 7, itemHeight: 44 },
        },
      }}
    >
      <App />
    </ConfigProvider>
  </React.StrictMode>,
)
