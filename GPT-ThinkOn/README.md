<p align="center">
  <img src="https://raw.githubusercontent.com/MiPoNianYou/UserScripts/main/assets/readme/gpt-thinkon-hero.svg" width="100%" alt="ChatGPT 输入框中的思考模式已开启">
</p>

## 功能

- 自动识别输入框旁的思考开关。
- 开关关闭时点击一次；已经开启时保持现状。
- 点击“新聊天”后，脚本也会为新对话的输入框自动开启思考模式。
- 如果用户先手动操作思考开关，脚本立即停止自动处理。
- 同一页面不反复切换思考模式。

## 工作方式

脚本在 `document-start` 开始监听页面，只选择输入框所在表单内、可见且唯一的思考开关。思考开关的状态连续 2 帧保持稳定后，脚本在关闭时点击一次，然后断开监听。点击“新聊天”后，脚本会等待页面进入新对话并出现新的输入框，再对新输入框重复同样的判断。已处理过的输入框不会再次触发自动点击。
