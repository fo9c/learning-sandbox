import React from 'react';
import {createRoot} from 'react-dom/client';
import {FluentProvider,webLightTheme} from '@fluentui/react-components';
import OrderEntry from './order-entry.jsx';
// Sales entry has no presentation screen; old screen bookmarks open the entry page.
if(location.hash.startsWith('#/screen'))history.replaceState(null,'',location.pathname+location.search);
document.title='新建销售订单';
function App(){return <FluentProvider theme={webLightTheme}><a className="oe-skip" href="#order-main" onClick={e=>{e.preventDefault();document.getElementById('order-main')?.focus()}}>跳至订单录入</a><div className="oe-standalone"><header className="oe-page-header"><h1>新建销售订单</h1></header><main id="order-main" tabIndex={-1}><OrderEntry/></main></div></FluentProvider>}
createRoot(document.getElementById('root')).render(<App/>);
