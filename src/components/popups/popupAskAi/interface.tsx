export interface AskAiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface PopupAskAiProps {
  originalText: string;
  handleOpenMenu: (isOpenMenu: boolean) => void;
  handleMenuMode: (menu: string) => void;
  t: (title: string) => string;
}

export interface PopupAskAiState {
  aiEnabled: boolean | null;
  question: string;
  messages: AskAiMessage[];
  loading: boolean;
  error: string;
}
