import React from "react";
import "./popupAskAi.css";
import {
  AskAiMessage,
  PopupAskAiProps,
  PopupAskAiState,
} from "./interface";
import { getLocalAiConfig, localAiStream } from "../../../utils/request/localAi";

const SYSTEM_PROMPT =
  "你是一位细心的阅读助手。用户正在阅读时选中了一段文字并向你提问。" +
  "请优先结合选中的原文作答，回答简洁、准确、有条理；必要时可以举例说明。" +
  "使用与用户问题相同的语言回答。";

const QUICK_QUESTIONS = ["解释这段话", "总结要点", "翻译成中文"];

class PopupAskAi extends React.Component<PopupAskAiProps, PopupAskAiState> {
  private seq = 0;
  private alive = true;
  private listRef: HTMLDivElement | null = null;

  constructor(props: PopupAskAiProps) {
    super(props);
    this.state = {
      aiEnabled: null,
      question: "",
      messages: [],
      loading: false,
      error: "",
    };
  }

  componentDidMount() {
    getLocalAiConfig()
      .then((cfg) => {
        if (this.alive) this.setState({ aiEnabled: !!(cfg && cfg.enabled) });
      })
      .catch(() => {
        if (this.alive) this.setState({ aiEnabled: false });
      });
  }

  componentWillUnmount() {
    this.alive = false;
    this.seq++;
  }

  componentDidUpdate() {
    if (this.listRef) {
      this.listRef.scrollTop = this.listRef.scrollHeight;
    }
  }

  send = (preset?: string) => {
    if (this.state.loading) return;
    const q = (preset !== undefined ? preset : this.state.question).trim();
    if (!q) return;
    const original = (this.props.originalText || "").trim();
    const history = this.state.messages
      .map((m) => (m.role === "user" ? "用户：" : "助手：") + m.content)
      .join("\n\n");
    const prompt =
      (original ? "选中的原文：\n\"\"\"\n" + original + "\n\"\"\"\n\n" : "") +
      (history ? "之前的对话：\n" + history + "\n\n" : "") +
      "用户问题：" + q;
    const seq = ++this.seq;
    this.setState((prev) => ({
      question: "",
      loading: true,
      error: "",
      messages: prev.messages.concat(
        { role: "user", content: q } as AskAiMessage,
        { role: "assistant", content: "" } as AskAiMessage
      ),
    }));
    localAiStream(
      prompt,
      SYSTEM_PROMPT,
      (chunk) => {
        if (!this.alive || seq !== this.seq) return;
        this.setState((prev) => {
          const msgs = prev.messages.slice();
          const last = msgs[msgs.length - 1];
          if (!last || last.role !== "assistant") return null;
          msgs[msgs.length - 1] = {
            role: "assistant",
            content: last.content + chunk,
          };
          return { messages: msgs };
        });
      },
      () => {
        if (!this.alive || seq !== this.seq) return;
        this.setState({ loading: false });
      }
    ).catch((e: any) => {
      if (!this.alive || seq !== this.seq) return;
      const msg = (e && e.message) || String(e) || "AI 请求失败";
      this.setState((prev) => {
        const msgs = prev.messages.slice();
        const last = msgs[msgs.length - 1];
        if (last && last.role === "assistant" && !last.content) msgs.pop();
        return { messages: msgs, loading: false, error: msg };
      });
    });
  };

  handleClose = () => {
    this.seq++;
    this.props.handleOpenMenu(false);
    this.props.handleMenuMode("");
  };

  handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      const native: any = e.nativeEvent;
      if (native.isComposing || native.keyCode === 229) return;
      e.preventDefault();
      this.send();
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.handleClose();
    }
  };

  render() {
    const { aiEnabled, messages, loading, error, question } = this.state;
    const original = (this.props.originalText || "").trim();
    return (
      <div className="askai-container">
        <div className="askai-head">
          <div className="askai-title">
            <span className="askai-badge">AI</span>
            <span>{this.props.t("Ask AI")}</span>
          </div>
          <button
            type="button"
            className="askai-close"
            title={this.props.t("Close")}
            onClick={this.handleClose}
          >
            ×
          </button>
        </div>
        {original && (
          <div className="askai-quote" title={original}>
            <span className="askai-quote-label">{this.props.t("Selected text")}</span>
            <span className="askai-quote-text">{original}</span>
          </div>
        )}
        {aiEnabled === null && (
          <div className="askai-empty">
            <p>{this.props.t("Checking AI settings...")}</p>
          </div>
        )}
        {aiEnabled === false && (
          <div className="askai-empty">
            <p>{this.props.t("AI service is not enabled yet.")}</p>
            <p className="askai-hint">
              {this.props.t(
                "Please fill in the API URL, API Key and model in Me → AI Settings and enable it first."
              )}
            </p>
          </div>
        )}
        {aiEnabled === true && (
          <>
            <div
              className="askai-messages"
              ref={(el) => {
                this.listRef = el;
              }}
            >
              {messages.length === 0 && (
                <div className="askai-welcome">
                  <p>
                    {this.props.t(
                      "Ask anything about the selected text. AI will answer based on it."
                    )}
                  </p>
                  <div className="askai-quick">
                    {QUICK_QUESTIONS.map((item) => (
                      <button
                        type="button"
                        key={item}
                        onClick={() => this.send(item)}
                      >
                        {this.props.t(item)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, index) => {
                const isLast = index === messages.length - 1;
                return (
                  <div
                    key={index}
                    className={
                      "askai-msg askai-msg-" +
                      (m.role === "user" ? "user" : "assistant")
                    }
                  >
                    {m.role === "assistant" && !m.content && isLast && loading
                      ? this.props.t("Thinking...")
                      : m.content}
                  </div>
                );
              })}
              {error && <div className="askai-error">{error}</div>}
            </div>
            <div className="askai-input-row">
              <textarea
                className="askai-input"
                value={question}
                autoFocus
                rows={2}
                placeholder={this.props.t(
                  "Type your question, Enter to send, Shift+Enter for a new line"
                )}
                onChange={(e) => this.setState({ question: e.target.value })}
                onKeyDown={this.handleKeyDown}
              />
              <button
                type="button"
                className="askai-send"
                disabled={loading || !question.trim()}
                onClick={() => this.send()}
              >
                {loading
                  ? this.props.t("Answering...")
                  : this.props.t("Send")}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }
}

export default PopupAskAi;
