import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { installGlobalErrorHandler } from './plugins/globalError'
// 视觉层 V1.2：tokens.css = 唯一色源（--ui-*）；ui.css = 多页重复的排版原子
import './styles/tokens.css'
import './styles/ui.css'

const app = createApp(App)
const pinia = createPinia()

// 全局错误兜底（L16）：必须在 mount 前装，覆盖挂载期渲染错误；原生 DOM 层不依赖组件树。
installGlobalErrorHandler(app)

app.use(pinia)
app.use(router)
app.mount('#app')
