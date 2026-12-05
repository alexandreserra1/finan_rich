package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/llm"
)

const localEndpoint = "http://127.0.0.1:11434"

type localOllama struct {
	endpoint string
	client   *http.Client
	round    int
}

func newLocalOllama(endpoint string) (*localOllama, error) {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "http" || parsed.Hostname() != "127.0.0.1" || parsed.Port() == "" || parsed.User != nil || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return nil, errors.New("Ollama exige endereço HTTP IPv4 local explícito")
	}
	transport := &http.Transport{DisableKeepAlives: true, ResponseHeaderTimeout: 3 * time.Minute,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			if network != "tcp" || address != parsed.Host {
				return nil, errors.New("destino fora do endereço local fixado")
			}
			dialer := net.Dialer{Timeout: 2 * time.Second}
			return dialer.DialContext(ctx, "tcp4", parsed.Host)
		}}
	return &localOllama{endpoint: endpoint, client: &http.Client{Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}

func (provider *localOllama) request(ctx context.Context, path string, payload any) ([]byte, error) {
	if path != "/api/tags" && path != "/api/show" && path != "/api/chat" {
		return nil, errors.New("rota não autorizada")
	}
	method := http.MethodGet
	var body []byte
	if path != "/api/tags" {
		method = http.MethodPost
		var err error
		body, err = json.Marshal(payload)
		if err != nil || len(body) > 128<<10 {
			return nil, errors.New("pedido inválido ou grande demais")
		}
	}
	request, err := http.NewRequestWithContext(ctx, method, provider.endpoint+path, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("pedido local inválido")
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := provider.client.Do(request)
	if err != nil {
		return nil, errors.New("falha ou prazo na conexão local")
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, (1<<20)+1))
	if err != nil || len(data) > 1<<20 {
		return nil, errors.New("resposta local incompleta ou grande demais")
	}
	if response.StatusCode != http.StatusOK {
		var payload struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(data, &payload) == nil {
			failure := failureClass(&llm.APIError{Status: response.StatusCode, Message: payload.Error})
			if failure != "" {
				return nil, classifiedFailure(failure)
			}
		}
		return nil, errors.New("Ollama local recusou o pedido; detalhes omitidos")
	}
	return data, nil
}

func (provider *localOllama) preflight(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	data, err := provider.request(ctx, "/api/tags", nil)
	if err != nil {
		return err
	}
	var tags struct {
		Models []struct {
			Name        string `json:"name"`
			Digest      string `json:"digest"`
			RemoteHost  string `json:"remote_host"`
			RemoteModel string `json:"remote_model"`
		} `json:"models"`
	}
	var raw json.RawMessage
	if strictJSON(data, &raw) != nil || json.Unmarshal(data, &tags) != nil {
		return errors.New("lista local de modelos inválida")
	}
	found := 0
	for _, model := range tags.Models {
		if model.Name == baseline {
			if model.Digest != baselineDigest || model.RemoteHost != "" || model.RemoteModel != "" {
				return errors.New("modelo local diverge do digest ou aponta para origem remota")
			}
			found++
		}
	}
	if found != 1 {
		return errors.New("baseline fixado não encontrado uma única vez; download não permitido")
	}
	data, err = provider.request(ctx, "/api/show", map[string]string{"model": baseline})
	if err != nil {
		return err
	}
	var details struct {
		RemoteHost  string `json:"remote_host"`
		RemoteModel string `json:"remote_model"`
	}
	_, object := jsonObject(data)
	if !object || strictJSON(data, &raw) != nil || json.Unmarshal(data, &details) != nil || details.RemoteHost != "" || details.RemoteModel != "" {
		return errors.New("origem do modelo ausente, inválida ou remota")
	}
	return nil
}

type wireCall struct {
	ID       string `json:"id,omitempty"`
	Function struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	} `json:"function"`
}

type wireMessage struct {
	Role      string     `json:"role"`
	Content   string     `json:"content"`
	ToolName  string     `json:"tool_name,omitempty"`
	ToolCalls []wireCall `json:"tool_calls,omitempty"`
}

func (provider *localOllama) Chat(ctx context.Context, request llm.Request, emit func(string)) (llm.Reply, error) {
	messages := []wireMessage{}
	if request.System != "" {
		messages = append(messages, wireMessage{Role: "system", Content: request.System})
	}
	for _, message := range request.Messages {
		item := wireMessage{Role: string(message.Role), Content: message.Content, ToolName: message.ToolName}
		for _, call := range message.ToolCalls {
			wire := wireCall{}
			wire.Function.Name, wire.Function.Arguments = call.Name, call.Args
			item.ToolCalls = append(item.ToolCalls, wire)
		}
		messages = append(messages, item)
	}
	tools := []map[string]any{}
	for _, tool := range request.Tools {
		tools = append(tools, map[string]any{"type": "function", "function": map[string]any{"name": tool.Name, "description": tool.Description, "parameters": tool.Parameters}})
	}
	payload := map[string]any{"model": baseline, "messages": messages,
		"stream": true, "think": false, "keep_alive": 0,
		"options": map[string]any{"num_ctx": 8192, "temperature": 0.7, "top_p": 0.8, "top_k": 20}}
	if len(tools) > 0 {
		payload["tools"] = tools
	}
	data, err := provider.request(ctx, "/api/chat", payload)
	if err != nil {
		return llm.Reply{}, err
	}
	provider.round++
	reply, err := readCompleteChat(bytes.NewReader(data), baseline, provider.round)
	if err == nil {
		emit(reply.Text)
	}
	return reply, err
}

func readCompleteChat(reader io.Reader, model string, round int) (llm.Reply, error) {
	scanner := bufio.NewScanner(io.LimitReader(reader, (1<<20)+1))
	scanner.Buffer(make([]byte, 4096), 64<<10)
	reply, done, total := llm.Reply{}, false, 0
	invalid := errors.New("stream incompleto, truncado, com erro ou fora dos limites")
	for scanner.Scan() {
		line := scanner.Bytes()
		total += len(line) + 1
		if len(bytes.TrimSpace(line)) == 0 {
			continue
		}
		var chunk struct {
			Model      string      `json:"model"`
			Message    wireMessage `json:"message"`
			Done       bool        `json:"done"`
			DoneReason string      `json:"done_reason"`
			Error      string      `json:"error"`
		}
		var raw json.RawMessage
		if done || total > 1<<20 || strictJSON(line, &raw) != nil || json.Unmarshal(line, &chunk) != nil {
			return llm.Reply{}, invalid
		}
		if chunk.Error != "" {
			if class := failureClass(&llm.APIError{Status: 500, Message: chunk.Error}); class != "" {
				return llm.Reply{}, classifiedFailure(class)
			}
			return llm.Reply{}, invalid
		}
		if chunk.Model != model || chunk.Message.Role != "assistant" {
			return llm.Reply{}, invalid
		}
		if chunk.Done && chunk.DoneReason != "stop" {
			return llm.Reply{}, invalid
		}
		done = chunk.Done
		reply.Text += chunk.Message.Content
		for _, call := range chunk.Message.ToolCalls {
			if _, valid := jsonObject(call.Function.Arguments); !valid || len(call.Function.Arguments) > 4096 || strings.TrimSpace(call.Function.Name) == "" {
				return llm.Reply{}, invalid
			}
			if call.ID == "" {
				call.ID = fmt.Sprintf("round_%d_call_%d", round, len(reply.ToolCalls)+1)
			}
			reply.ToolCalls = append(reply.ToolCalls, llm.ToolCall{ID: call.ID, Name: call.Function.Name, Args: call.Function.Arguments})
		}
		if len(reply.Text) > 16384 || len(reply.ToolCalls) > 8 {
			return llm.Reply{}, invalid
		}
	}
	if scanner.Err() != nil || !done || strings.TrimSpace(reply.Text) == "" && len(reply.ToolCalls) == 0 {
		return llm.Reply{}, invalid
	}
	reply.Text = visibleReply(reply.Text)
	if reply.Text == "" && len(reply.ToolCalls) == 0 {
		return llm.Reply{}, invalid
	}
	return reply, nil
}

func visibleReply(text string) string {
	var visible strings.Builder
	for text != "" {
		opening := strings.Index(text, "<think>")
		if opening < 0 {
			visible.WriteString(text)
			break
		}
		visible.WriteString(text[:opening])
		text = text[opening+len("<think>"):]
		closing := strings.Index(text, "</think>")
		if closing < 0 {
			break
		}
		text = text[closing+len("</think>"):]
	}
	return strings.TrimSpace(visible.String())
}

func failureClass(err error) string {
	var api *llm.APIError
	if !errors.As(err, &api) {
		return ""
	}
	if llm.ToolsUnsupported(err) {
		return "tools_unsupported"
	}
	message := strings.ToLower(api.Message)
	if strings.Contains(message, "tool call") || strings.Contains(message, "tool_use_failed") || strings.Contains(message, "failed to call a function") {
		return "tool_call_glitch"
	}
	return ""
}

func classifiedFailure(class string) error {
	switch class {
	case "tools_unsupported":
		return &llm.APIError{Status: 400, Message: "tools unsupported"}
	case "tool_call_glitch":
		return &llm.APIError{Status: 500, Message: "tool call failed"}
	default:
		return errors.New("falha local não reconhecida")
	}
}
