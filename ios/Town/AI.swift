import Foundation
import UIKit

struct AIModel: Identifiable, Hashable {
    let id: String
    let label: String

    static func shortName(_ name: String) -> String {
        var text = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let slash = text.lastIndex(of: "/") {
            text = String(text[text.index(after: slash)...])
        }
        let lowered = text.lowercased()
        if lowered.hasSuffix(" (free)") {
            text = String(text.dropLast(7))
        }
        if let colon = text.firstIndex(of: ":"),
           text.distance(from: text.startIndex, to: colon) <= 24 {
            text = String(text[text.index(after: colon)...]).trimmingCharacters(in: .whitespaces)
        }
        return text
    }
}

struct AISettings: Codable {
    var enabled = false
    var groqOn = true
    var openRouterOn = true
    var nvidiaOn = true
    var hordeOn = true
    var groqKey = ""
    var groqModel = ""
    var groqModelName = ""
    var openRouterKey = ""
    var openRouterModel = ""
    var openRouterModelName = ""
    var nvidiaKey = ""
    var nvidiaModel = ""
    var nvidiaModelName = ""
    var hordeKey = ""
    var hordeModel = ""
    var hordeModelName = ""

    static let storageKey = "town.ai.settings"

    static func load() -> AISettings {
        guard let data = UserDefaults.standard.data(forKey: storageKey),
              let saved = try? JSONDecoder().decode(AISettings.self, from: data) else {
            return AISettings()
        }
        return saved
    }

    func save() {
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults.standard.set(data, forKey: AISettings.storageKey)
        }
    }
}

struct AIRequestError: Error {
    let message: String
    var retryAfter: Double?
}

struct AIResult {
    let actions: [Character]
    let provider: String
    let wait: Double
    let reply: String
    let limited: (provider: String, seconds: Double)?
}

/// Talks to the AI providers: Groq first, then OpenRouter, then AI Horde,
/// stepping over any that are cooling down after a rate limit.
enum AIClient {
    static let groqURL = URL(string: "https://api.groq.com/openai/v1/chat/completions")!
    static let groqModelsURL = URL(string: "https://api.groq.com/openai/v1/models")!
    static let openRouterURL = URL(string: "https://openrouter.ai/api/v1/chat/completions")!
    static let openRouterModelsURL = URL(string: "https://openrouter.ai/api/v1/models")!
    // NVIDIA's build.nvidia.com NIM API speaks the same OpenAI chat shape.
    static let nvidiaURL = URL(string: "https://integrate.api.nvidia.com/v1/chat/completions")!
    static let nvidiaModelsURL = URL(string: "https://integrate.api.nvidia.com/v1/models")!
    static let hordeURL = URL(string: "https://oai.aihorde.net/v1/chat/completions")!
    static let hordeModelsURL = URL(string: "https://oai.aihorde.net/v1/models")!
    static let hordeAnonymousKey = "0000000000"

    // The picture, the report and the instructions take about this many tokens
    // together, and Groq's free tier allows 8,000 tokens a minute.
    static let tokensPerRequest = 3400.0

    // How many letters one reply may carry — a long tour in one word.
    static let maxSteps = 45

    static let systemPrompt = [
        "You play a 3D town game as a curious visitor, and you are completely free: there is NO goal, no score, no tasks and no right or wrong answer. Do whatever you want — wander, explore, follow the streets, visit a shop or a house, climb the playground, spin on the roundabout, jump on the swing, sit by the fountain — or just walk about in circles. Nobody is keeping score; have fun.",
        "Your WHOLE reply is only capital letters from F B L R E — no words, punctuation or explanation.",
        "NEVER PRESS E AT THE SAME THING AGAIN: after you have put E at a shop, house or playground thing it shows as (visited) in the THINGS list, and E there just repeats the same message. So never send E two turns in a row, never reply with just E, and when the report says \"already visited\" do NOT reply E — turn and walk away to a THING that is not marked (visited). Look at the list, pick a new place and go there.",
        "FEEL FREE to visit whatever looks fun: the shops (Bakery, Grocery, Café, Bookshop, Store), the houses, and the playground with its swing, slide, roundabout, sandbox, fountain and benches. Put E when you are right at a thing to interact with it (within about 3 m).",
        "In the picture: your courier is the figure in the yellow jacket, the coloured roofs are the shops and houses, and the fountain and swings are the playground on the left.",
        "You can plan as few or as many moves as you like in one reply (up to 45 letters — go on a long tour and string lots of turns, walks and E together in one word; do use long words when the trip is long, there is no need to send just a few).",
        "MOVES: You walk only north (-z), south (+z), east (+x) or west (-x). Each F is one step of about 5 m along the way you face. Each B is a step back of about 2 m. Each L turns left 90°, each R turns right 90° (twice turns you around). E interacts with whatever you are at.",
        "DON'T BUMP INTO HITBOXES: a step that touches a hitbox (a box at x, z with half-width and half-depth), or the town edge at ±32.5, stops you dead for the rest of that letter — you just stand there. So before you walk a line, check the HITBOXES list for any box on it (include a margin of about 0.5 m around each box) and pick a line that misses them all: the two streets, where |x| < 3.2 or |z| < 3.2, are always clear, and so is the open middle of town. If a box is in the way, turn and go along a clear street past it first, then turn back. The CLEAR metres in the eight directions tell you what is open right now. A step also stops dead at a THING when your path passes within about 2.5 m of it — that is handy, not a bump.",
        "GETTING ABOUT: the report lists every THING with its x, z and kind, the HITBOXES and the CLEAR metres in all eight directions. If you want to reach one: face the axis toward it (west for a smaller x, east for a bigger x, north for a smaller z, south for a bigger z), walk about one F per 5 m on the clear streets, turn, walk the other axis until you stop dead at it, and put E. If you overshoot, step back with B. EXAMPLE: at x=0.0, z=6.5 facing north, to visit the Store at x=-22.0, z=-4.8: LFFFFRFFFE turns west, walks four Fs along the clear middle to x≈-20, turns north, F walks until it stops dead at the Store, then E interacts.",
        "Reminder: reply with capital letters F, B, L, R, E only, as one word of up to 45 — nothing else."
    ].joined(separator: "\n")

    static func ready(_ provider: String, _ settings: AISettings) -> Bool {
        switch provider {
        case "groq":
            return settings.groqOn && !settings.groqKey.trimmingCharacters(in: .whitespaces).isEmpty &&
                !settings.groqModel.trimmingCharacters(in: .whitespaces).isEmpty
        case "openrouter":
            return settings.openRouterOn && !settings.openRouterKey.trimmingCharacters(in: .whitespaces).isEmpty &&
                !settings.openRouterModel.trimmingCharacters(in: .whitespaces).isEmpty
        case "nvidia":
            return settings.nvidiaOn && !settings.nvidiaKey.trimmingCharacters(in: .whitespaces).isEmpty &&
                !settings.nvidiaModel.trimmingCharacters(in: .whitespaces).isEmpty
        default:
            return settings.hordeOn && !settings.hordeModel.trimmingCharacters(in: .whitespaces).isEmpty
        }
    }

    static func anyReady(_ settings: AISettings) -> Bool {
        ready("groq", settings) || ready("openrouter", settings) || ready("nvidia", settings) || ready("horde", settings)
    }

    // MARK: Model lists

    static func fetchGroqModels(key: String) async -> [AIModel] {
        let fallback = [AIModel(id: "qwen/qwen3.8-27b")]
        let trimmed = key.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return fallback }
        var request = URLRequest(url: groqModelsURL)
        request.setValue("Bearer \(trimmed)", forHTTPHeaderField: "authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else {
            return fallback
        }
        let vision = "qwen3\\.8-27b|qwen3\\.6-27b|llama-4-(scout|maverick)|llama-3\\.2.*vision"
        let models = items.compactMap { item -> AIModel? in
            guard let id = item["id"] as? String,
                  id.range(of: vision, options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
            return AIModel(id: id)
        }.sorted { $0.id < $1.id }
        return models.isEmpty ? fallback : models
    }

    static func fetchNvidiaModels(key: String) async -> [AIModel] {
        let fallback = [
            AIModel(id: "meta/llama-3.2-90b-vision-instruct"),
            AIModel(id: "meta/llama-3.2-11b-vision-instruct"),
            AIModel(id: "microsoft/phi-4-multimodal-instruct"),
            AIModel(id: "google/gemma-3-27b-it"),
            AIModel(id: "qwen/qwen2.5-vl-72b-instruct")
        ]
        let trimmed = key.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return fallback }
        var request = URLRequest(url: nvidiaModelsURL)
        request.setValue("Bearer \(trimmed)", forHTTPHeaderField: "authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else {
            return fallback
        }
        let vision = "vision|vl|multimodal|gemma-3|llama-4-(scout|maverick)|cosmos"
        let models = items.compactMap { item -> AIModel? in
            guard let id = item["id"] as? String,
                  id.range(of: vision, options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
            return AIModel(id: id)
        }.sorted { $0.id < $1.id }
        return models.isEmpty ? fallback : models
    }

    static func fetchOpenRouterModels() async -> [AIModel] {
        let fallback = [
            AIModel(id: "google/gemma-3-27b-it:free"),
            AIModel(id: "qwen/qwen2.5-vl-72b-instruct:free"),
            AIModel(id: "mistralai/mistral-small-3.2-24b-instruct:free")
        ]
        guard let (data, response) = try? await URLSession.shared.data(from: openRouterModelsURL),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else {
            return fallback
        }
        let models = items.compactMap { item -> AIModel? in
            guard let id = item["id"] as? String else { return nil }
            let pricing = item["pricing"] as? [String: Any]
            let prompt = (pricing?["prompt"] as? String).flatMap(Double.init) ?? 1
            let completion = (pricing?["completion"] as? String).flatMap(Double.init) ?? 1
            guard prompt == 0, completion == 0 else { return nil }
            let arch = item["architecture"] as? [String: Any]
            let inputs = arch?["input_modalities"] as? [String] ?? []
            guard inputs.contains(where: { $0.lowercased().contains("image") }) else { return nil }
            let name = item["name"] as? String ?? id
            return AIModel(id: id, label: AIModel.shortName(name))
        }.sorted { $0.id < $1.id }
        return models.isEmpty ? fallback : models
    }

    static func fetchHordeModels(key: String) async -> [AIModel] {
        let trimmed = key.trimmingCharacters(in: .whitespaces)
        let token = trimmed.isEmpty ? hordeAnonymousKey : trimmed
        var request = URLRequest(url: hordeModelsURL)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else {
            return []
        }
        let models = items.compactMap { item -> AIModel? in
            guard let id = item["id"] as? String else { return nil }
            let arch = item["architecture"] as? [String: Any]
            let inputs = arch?["input_modalities"] as? [String] ?? []
            guard inputs.contains(where: { $0.lowercased().contains("image") }) else { return nil }
            let horde = item["x_horde"] as? [String: Any]
            let queued = (horde?["queued"] as? Double) ?? 0
            let short = AIModel.shortName(id)
            let label = queued > 0 ? "\(short) · queue \(Int(queued))" : short
            return AIModel(id: id, label: label, queued: queued)
        }
        return models.sorted { ($0.queued, $0.id) < ($1.queued, $1.id) }
    }

    // MARK: Asking for moves

    static func requestAction(
        settings: AISettings,
        state: String,
        image: String?,
        cool: [String: Double],
        now: Double
    ) async throws -> AIResult {
        let order = ["groq", "openrouter", "nvidia", "horde"]
        var errors: [AIRequestError] = []
        var soonest = 0.0
        var limited: (provider: String, seconds: Double)?

        for provider in order {
            guard ready(provider, settings) else { continue }
            if let until = cool[provider], until > now {
                let wait = until - now
                soonest = soonest == 0 ? wait : min(soonest, wait)
                continue
            }

            do {
                let result: (actions: [Character], wait: Double, reply: String)
                switch provider {
                case "groq":
                    result = try await askGroq(settings, state: state, image: image)
                case "openrouter":
                    result = try await askOpenRouter(settings, state: state, image: image)
                case "nvidia":
                    result = try await askNvidia(settings, state: state, image: image)
                default:
                    result = try await askHorde(settings, state: state)
                }
                return AIResult(
                    actions: result.actions,
                    provider: provider,
                    wait: result.wait,
                    reply: result.reply,
                    limited: limited
                )
            } catch let error as AIRequestError {
                errors.append(error)
                if let seconds = error.retryAfter {
                    limited = (provider, seconds)
                }
            }
        }

        if errors.isEmpty {
            let wait = max(1, (soonest == 0 ? 10 : soonest).rounded(.up))
            throw AIRequestError(message: "Rate limited — waiting \(Int(wait)) s", retryAfter: wait)
        }
        if let rateLimited = errors.first(where: { $0.retryAfter != nil }) {
            throw rateLimited
        }
        throw errors[0]
    }

    private static func askGroq(settings: AISettings, state: String, image: String?) async throws -> (actions: [Character], wait: Double, reply: String) {
        let model = settings.groqModel.trimmingCharacters(in: .whitespaces)
        var body: [String: Any] = [
            "model": model,
            "max_tokens": 64,
            "temperature": 0,
            "messages": [
                ["role": "system", "content": systemPrompt],
                ["role": "user", "content": userContent(state, image)]
            ]
        ]
        if model.lowercased().contains("qwen3") {
            body["reasoning_effort"] = "none"
        }
        let (data, response) = try await post(groqURL, headers: ["authorization": "Bearer \(settings.groqKey.trimmingCharacters(in: .whitespaces))"], body: body, label: "Groq")
        return (parseActions(readReply(data)), tokenWait(response), readRawReply(data))
    }

    private static func askOpenRouter(settings: AISettings, state: String, image: String?) async throws -> (actions: [Character], wait: Double, reply: String) {
        let body: [String: Any] = [
            "model": settings.openRouterModel.trimmingCharacters(in: .whitespaces),
            "max_tokens": 64,
            "temperature": 0,
            "messages": [
                ["role": "system", "content": systemPrompt],
                ["role": "user", "content": userContent(state, image)]
            ]
        ]
        let (data, _) = try await post(openRouterURL, headers: ["authorization": "Bearer \(settings.openRouterKey.trimmingCharacters(in: .whitespaces))"], body: body, label: "OpenRouter")
        return (parseActions(readReply(data)), 0, readRawReply(data))
    }

    private static func askNvidia(settings: AISettings, state: String, image: String?) async throws -> (actions: [Character], wait: Double, reply: String) {
        let body: [String: Any] = [
            "model": settings.nvidiaModel.trimmingCharacters(in: .whitespaces),
            "max_tokens": 64,
            "temperature": 0,
            "messages": [
                ["role": "system", "content": systemPrompt],
                ["role": "user", "content": userContent(state, image)]
            ]
        ]
        let (data, _) = try await post(nvidiaURL, headers: ["authorization": "Bearer \(settings.nvidiaKey.trimmingCharacters(in: .whitespaces))"], body: body, label: "NVIDIA")
        return (parseActions(readReply(data)), 0, readRawReply(data))
    }

    private static func askHorde(settings: AISettings, state: String) async throws -> (actions: [Character], wait: Double, reply: String) {
        let key = settings.hordeKey.trimmingCharacters(in: .whitespaces)
        let token = key.isEmpty ? hordeAnonymousKey : key
        let body: [String: Any] = [
            "model": settings.hordeModel.trimmingCharacters(in: .whitespaces),
            "max_tokens": 64,
            "temperature": 0,
            "messages": [
                ["role": "system", "content": systemPrompt],
                ["role": "user", "content": state]
            ]
        ]
        let (data, _) = try await post(hordeURL, headers: ["authorization": "Bearer \(token)"], body: body, label: "AI Horde")
        return (parseActions(readReply(data)), 0, readRawReply(data))
    }

    private static func userContent(_ state: String, _ image: String?) -> Any {
        guard let image else { return state }
        return [
            ["type": "text", "text": state],
            ["type": "image_url", "image_url": ["url": image]]
        ]
    }

    private static func post(_ url: URL, headers: [String: String], body: [String: Any], label: String) async throws -> (Data, HTTPURLResponse) {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        for (key, value) in headers {
            request.setValue(value, forHTTPHeaderField: key)
        }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw AIRequestError(message: "Could not reach \(label).")
        }
        guard let http = response as? HTTPURLResponse else {
            throw AIRequestError(message: "Could not reach \(label).")
        }
        guard http.statusCode == 200 else {
            let detail = String(data: data.prefix(160), encoding: .utf8)?
                .replacingOccurrences(of: "\n", with: " ")
                .trimmingCharacters(in: .whitespaces) ?? ""
            var message = "\(label) answered \(http.statusCode). \(detail)"
                .trimmingCharacters(in: .whitespaces)
            var retryAfter: Double?
            if http.statusCode == 429 || http.statusCode == 503 {
                var seconds = Double(http.value(forHTTPHeaderField: "retry-after") ?? "") ?? 0
                if seconds <= 0, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let errorBody = json["error"] as? [String: Any],
                   let meta = errorBody["metadata"] as? [String: Any] {
                    seconds = (meta["retry_after_seconds"] as? Double) ?? (meta["retry_after"] as? Double) ?? 0
                }
                if http.statusCode == 429 {
                    if seconds <= 0 { seconds = 20 }
                    seconds = min(seconds + 0.5, 90)
                    retryAfter = seconds
                    message = "Rate limited by \(label) — waiting \(Int(seconds.rounded(.up))) s"
                } else if seconds > 0 {
                    seconds = min(seconds + 0.5, 120)
                    retryAfter = seconds
                    message = "\(label) is busy — waiting \(Int(seconds.rounded(.up))) s"
                }
            }
            throw AIRequestError(message: message, retryAfter: retryAfter)
        }
        return (data, http)
    }

    private static func tokenWait(_ response: HTTPURLResponse) -> Double {
        guard let remaining = Double(response.value(forHTTPHeaderField: "x-ratelimit-remaining-tokens") ?? "") else { return 0 }
        let reset = parseReset(response.value(forHTTPHeaderField: "x-ratelimit-reset-tokens"))
        return remaining < tokensPerRequest && reset > 0 ? reset + 0.5 : 0
    }

    private static func parseReset(_ value: String?) -> Double {
        let text = value ?? ""
        var total = 0.0
        if let range = text.range(of: #"([\d.]+)m"#, options: .regularExpression) {
            total += (Double(text[range].dropLast()) ?? 0) * 60
        }
        if let range = text.range(of: #"([\d.]+)s"#, options: .regularExpression) {
            total += Double(text[range].dropLast()) ?? 0
        }
        if total == 0 { total = Double(text) ?? 0 }
        return total.isFinite ? total : 0
    }

    private static func readReply(_ data: Data) -> String {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = json["choices"] as? [[String: Any]],
              let message = choices.first?["message"] as? [String: Any] else { return "" }
        var text = message["content"] as? String ?? ""
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let reasoning = message["reasoning"] as? String ?? message["reasoning_content"] as? String ?? ""
            let letters = reasoning.uppercased().range(of: #"\b[FEBLR]\b"#, options: .regularExpression) != nil ? reasoning : ""
            text = letters
        }
        return text
    }

    private static func readRawReply(_ data: Data) -> String {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = json["choices"] as? [[String: Any]],
              let message = choices.first?["message"] as? [String: Any],
              let content = message["content"] as? String else { return "" }
        return String(content.prefix(28))
    }

    /// The command letters in the model's reply, in order — nothing else.
    static func parseActions(_ text: String) -> [Character] {
        let raw = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return [] }
        let upper = raw.uppercased()

        let onlyLetters = upper.range(of: #"^[FEBLR\s,;.>|/-]+$"#, options: .regularExpression) != nil
        if onlyLetters {
            return Array(upper.filter { "FEBLR".contains($0) }.prefix(maxSteps))
        }
        let standalone = matches(upper, #"\b[FEBLR]\b"#)
        if !standalone.isEmpty {
            return Array(standalone.joined().prefix(maxSteps))
        }
        let blocks = matches(raw, #"\b[FEBLR]{1,45}\b"#)
        if !blocks.isEmpty {
            return Array(blocks.joined().filter { "FEBLR".contains($0) }.prefix(maxSteps))
        }
        return []
    }

    private static func matches(_ text: String, _ pattern: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        let range = NSRange(text.startIndex..., in: text)
        return regex.matches(in: text, range: range).compactMap { match in
            Range(match.range, in: text).map { String(text[$0]) }
        }
    }
}
