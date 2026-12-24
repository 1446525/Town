import SwiftUI

/// The on-screen layer over the SceneKit canvas: the status panel, the AI
/// status and badge, the nametag, the prompt, the toast, the buttons and the
/// touch controls.
struct HUDView: View {
    @EnvironmentObject private var controller: GameController

    private let panel = Color(red: 0.055, green: 0.07, blue: 0.1)

    var body: some View {
        GeometryReader { proxy in
            let insets = proxy.safeAreaInsets
            ZStack {
                topLeft(insets)
                topRight(insets)
                nameTag
                toast(insets)
                prompt(insets)
                touchControls(insets, proxy.size)
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .ignoresSafeArea()
        .sheet(isPresented: $controller.settingsOpen) {
            AISettingsView()
                .environmentObject(controller)
        }
    }

    private func topLeft(_ insets: EdgeInsets) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Visited \(controller.visited)")
                    .font(.system(size: 15, weight: .semibold))
                Text(controller.clockText)
                    .font(.system(size: 12, weight: .medium))
                    .opacity(0.75)
                Text(controller.coordsText)
                    .font(.system(size: 12, weight: .medium))
                    .opacity(0.75)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 14).fill(panel.opacity(0.62)))

            if let status = controller.aiStatusText {
                Text(status)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(RoundedRectangle(cornerRadius: 10).fill(panel.opacity(0.62)))
            }

            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.top, insets.top + 14)
        .padding(.leading, insets.left + 14)
        .padding(.trailing, 120)
        .allowsHitTesting(false)
    }

    private func topRight(_ insets: EdgeInsets) -> some View {
        VStack(alignment: .trailing, spacing: 6) {
            HStack(spacing: 10) {
                circleButton("gearshape.fill", label: "Settings") {
                    if controller.settingsOpen { controller.closeSettings() } else { controller.openSettings() }
                }
                circleButton("cpu", label: "Toggle AI control") {
                    controller.toggleAI()
                }
            }
            if let badge = controller.aiBadgeText {
                Text(badge)
                    .font(.system(size: 12, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Capsule().fill(panel.opacity(0.74)))
                    .allowsHitTesting(false)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        .padding(.top, insets.top + 14)
        .padding(.trailing, insets.right + 14)
    }

    private func circleButton(_ systemName: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 52, height: 52)
                .background(Circle().fill(panel.opacity(0.62)))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private var nameTag: some View {
        Group {
            if controller.nameTagVisible {
                Text(controller.nameTagText)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(Capsule().fill(panel.opacity(0.72)))
                    .position(x: controller.nameTagPosition.x, y: controller.nameTagPosition.y - 14)
            }
        }
        .allowsHitTesting(false)
    }

    private func toast(_ insets: EdgeInsets) -> some View {
        VStack {
            if controller.toastShown {
                Text(controller.toastText)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(panel.opacity(0.74)))
                    .padding(.horizontal, 24)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .padding(.top, insets.top + 84)
        .animation(.easeInOut(duration: 0.2), value: controller.toastShown)
        .allowsHitTesting(false)
    }

    private func prompt(_ insets: EdgeInsets) -> some View {
        VStack {
            Spacer()
            if !controller.promptText.isEmpty {
                Text(controller.promptText)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(panel.opacity(0.74)))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        .padding(.bottom, insets.bottom + 226)
        .allowsHitTesting(false)
    }

    private func touchControls(_ insets: EdgeInsets, _ size: CGSize) -> some View {
        ZStack {
            HoldButton(systemName: "arrow.up", label: "Walk forward", size: 68, action: .forward)
                .position(x: insets.left + 130, y: size.height - insets.bottom - 162)
            HoldButton(systemName: "arrow.down", label: "Walk backwards", size: 68, action: .back)
                .position(x: insets.left + 130, y: size.height - insets.bottom - 86)
            HoldButton(systemName: "arrow.counterclockwise", label: "Turn left", size: 68, action: .left)
                .position(x: insets.left + 54, y: size.height - insets.bottom - 124)
            HoldButton(systemName: "arrow.clockwise", label: "Turn right", size: 68, action: .right)
                .position(x: insets.left + 206, y: size.height - insets.bottom - 124)
            Button(action: { controller.interactTouch() }) {
                Image(systemName: "hand.raised.fill")
                    .font(.system(size: 30, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 84, height: 84)
                    .background(Circle().fill(panel.opacity(0.6)))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Interact")
            .position(x: size.width - insets.right - 66, y: size.height - insets.bottom - 138)
        }
    }
}

/// A round touch button that keeps its direction held while the thumb is down.
struct HoldButton: View {
    @EnvironmentObject private var controller: GameController
    let systemName: String
    let label: String
    let size: CGFloat
    let action: MoveDirection
    @State private var held = false

    var body: some View {
        Image(systemName: systemName)
            .font(.system(size: size * 0.38, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Circle().fill(Color(red: 0.055, green: 0.07, blue: 0.1).opacity(held ? 0.78 : 0.55)))
            .scaleEffect(held ? 0.94 : 1)
            .contentShape(Circle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { _ in
                        if !held {
                            held = true
                            controller.setTouch(action, true)
                        }
                    }
                    .onEnded { _ in
                        held = false
                        controller.setTouch(action, false)
                    }
            )
            .accessibilityLabel(label)
    }
}

/// The settings sheet: keys and vision models for Groq, OpenRouter, NVIDIA
/// and AI Horde, and the switch that lets the AI drive.
struct AISettingsView: View {
    @EnvironmentObject private var controller: GameController

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("Groq is asked first, then OpenRouter, then NVIDIA, then AI Horde, so when one runs into a rate limit the next one takes over. NVIDIA keys start with nvapi- and come from build.nvidia.com. Untick any you do not want. Each turn sends a small picture of the town with a short report. Keys stay on this device and are sent only to their own provider.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                Section("Groq") {
                    Toggle("Use Groq", isOn: $controller.groqOn)
                    SecureField("Groq API key", text: $controller.groqKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit { controller.loadGroqModels() }
                    Picker("Groq vision model", selection: $controller.groqModel) {
                        ForEach(controller.groqModels) { model in
                            Text(model.label).tag(model.id)
                        }
                    }
                }

                Section("OpenRouter") {
                    Toggle("Use OpenRouter", isOn: $controller.openRouterOn)
                    SecureField("OpenRouter API key", text: $controller.openRouterKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Picker("OpenRouter free vision model", selection: $controller.openRouterModel) {
                        ForEach(controller.openRouterModels) { model in
                            Text(model.label).tag(model.id)
                        }
                    }
                }

                Section("NVIDIA") {
                    Toggle("Use NVIDIA", isOn: $controller.nvidiaOn)
                    SecureField("NVIDIA API key (nvapi-...)", text: $controller.nvidiaKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit { controller.loadNvidiaModels() }
                    Picker("NVIDIA vision model", selection: $controller.nvidiaModel) {
                        ForEach(controller.nvidiaModels) { model in
                            Text(model.label).tag(model.id)
                        }
                    }
                }

                Section("AI Horde") {
                    Toggle("Use AI Horde", isOn: $controller.hordeOn)
                    SecureField("AI Horde API key (optional)", text: $controller.hordeKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit { controller.loadHordeModels() }
                    Picker("AI Horde model", selection: $controller.hordeModel) {
                        ForEach(controller.hordeModels) { model in
                            Text(model.label).tag(model.id)
                        }
                    }
                }

                Section {
                    Toggle("Let the AI control the character", isOn: $controller.enabled)
                    Button("Test connection") { controller.testAI() }
                    Button("Reload model lists") { controller.reloadModels() }
                    if !controller.settingsStatus.isEmpty {
                        Text(controller.settingsStatus)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Connect an AI")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { controller.closeSettings() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { controller.saveAISettings() }
                }
            }
        }
    }
}
