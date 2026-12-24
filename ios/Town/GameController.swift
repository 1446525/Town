import Foundation
import SceneKit
import UIKit

/// The game's brain: builds the town, walks the courier, walks the villagers,
/// moves the day into night, and can hand the courier over to an AI that looks
/// at a picture of the town and answers with command letters.
@MainActor
final class GameController: NSObject, ObservableObject {
    // MARK: Published readouts

    @Published private(set) var visited = 0
    @Published private(set) var clockText = "0:00"
    @Published private(set) var coordsText = "x 0.0 · z 6.5"
    @Published private(set) var promptText = ""
    @Published private(set) var toastText = ""
    @Published private(set) var toastShown = false
    @Published private(set) var aiStatusText: String?
    @Published private(set) var aiBadgeText: String?
    @Published private(set) var nameTagText = "Courier"
    @Published private(set) var nameTagPosition = CGPoint.zero
    @Published private(set) var nameTagVisible = false
    @Published var settingsOpen = false

    // MARK: Settings fields (edited by the settings sheet)

    @Published var groqKey = ""
    @Published var groqModel = ""
    @Published var groqOn = true
    @Published var openRouterKey = ""
    @Published var openRouterModel = ""
    @Published var openRouterOn = true
    @Published var nvidiaKey = ""
    @Published var nvidiaModel = ""
    @Published var nvidiaOn = true
    @Published var hordeKey = ""
    @Published var hordeModel = ""
    @Published var hordeOn = true
    @Published var enabled = false
    @Published private(set) var groqModels: [AIModel] = [AIModel(id: "qwen/qwen3.8-27b")]
    @Published private(set) var openRouterModels: [AIModel] = [
        AIModel(id: "google/gemma-3-27b-it:free"),
        AIModel(id: "qwen/qwen2.5-vl-72b-instruct:free"),
        AIModel(id: "mistralai/mistral-small-3.2-24b-instruct:free")
    ]
    @Published private(set) var nvidiaModels: [AIModel] = [
        AIModel(id: "meta/llama-3.2-90b-vision-instruct"),
        AIModel(id: "meta/llama-3.2-11b-vision-instruct"),
        AIModel(id: "microsoft/phi-4-multimodal-instruct"),
        AIModel(id: "google/gemma-3-27b-it"),
        AIModel(id: "qwen/qwen2.5-vl-72b-instruct")
    ]
    @Published private(set) var hordeModels: [AIModel] = []
    @Published var settingsStatus = ""
    @Published private(set) var loadingModels = false

    // MARK: World

    private var world: TownWorld?
    private weak var view: SCNView?
    private let cameraNode = SCNNode()
    private var displayLink: CADisplayLink?

    // MARK: Player

    private var time = 0.0
    private var playerX = 0.0
    private var playerZ = 6.5
    private var heading = Double.pi
    private var keys: Set<UIKeyboardHIDUsage> = []
    private var touchForward = false
    private var touchBack = false
    private var touchLeft = false
    private var touchRight = false
    private var visitedIndexes: Set<Int> = []
    private var interactCooldown = 0.0
    private var stepDistance = 0.0
    private var toastTime = 0.0
    private var lastPrompt = ""
    private var lastClock = ""
    private var lastCoords = ""

    // MARK: Day and night

    private var dayTime = 0.0
    private var skyDrawn = -1.0

    // MARK: AI

    private var aiSettings = AISettings.load()
    private var aiOn = false
    private var aiProvider = ""
    private var aiCool: [String: Double] = [:]
    private var aiQueue: [Character] = []
    private var aiCommand: (action: Character, until: Double)?
    private var aiStepAt = 0.0
    private var aiNextAt = 0.0
    private var aiLastStart = -100.0
    private var aiMinInterval = GameController.aiMinInterval
    private var aiWaitUntil = 0.0
    private var aiBusy = false
    private var aiError = ""
    private var aiSeq = 0
    private var aiTask: Task<Void, Never>?
    private var aiLastReply = ""
    private var aiLastTime = 0.0
    private var groqLoading = false
    private var groqKeyLoaded = ""
    private var openRouterLoading = false
    private var openRouterLoaded = false
    private var nvidiaLoading = false
    private var nvidiaKeyLoaded = ""
    private var hordeLoading = false
    private var hordeKeyLoaded: String?

    // MARK: Constants

    private static let playerRadius = 0.42
    private static let walkSpeed = 3.6
    private static let backSpeed = 2.2
    private static let turnSpeed = 2.5
    private static let interactRange = 3.5
    private static let stopAhead = 2.5
    private static let sensorRange = 10.0
    private static let bound = 32.5
    private static let dayLength = 120.0
    private static let aiFStep = 5.0
    private static let aiBStep = 2.0
    private static let aiDuration: [Character: Double] = [
        "F": GameController.aiFStep / GameController.walkSpeed,
        "B": GameController.aiBStep / GameController.backSpeed,
        "L": (.pi / 2) / GameController.turnSpeed,
        "R": (.pi / 2) / GameController.turnSpeed
    ]
    private static let aiMinInterval = 6.5
    private static let providerNames = ["groq": "Groq", "openrouter": "OpenRouter", "nvidia": "NVIDIA", "horde": "AI Horde"]
    private static let directions = ["ahead", "ahead-left", "left", "behind-left", "behind", "behind-right", "right", "ahead-right"]

    private static let skyKeys: [(at: Double, top: UIColor, mid: UIColor, low: UIColor, horizon: UIColor)] = [
        (0.0,
         UIColor(red: 0.25, green: 0.53, blue: 0.82, alpha: 1),
         UIColor(red: 0.56, green: 0.77, blue: 0.93, alpha: 1),
         UIColor(red: 0.81, green: 0.91, blue: 0.97, alpha: 1),
         UIColor(red: 0.95, green: 0.93, blue: 0.88, alpha: 1)),
        (0.25,
         UIColor(red: 0.23, green: 0.23, blue: 0.47, alpha: 1),
         UIColor(red: 0.65, green: 0.40, blue: 0.55, alpha: 1),
         UIColor(red: 0.95, green: 0.60, blue: 0.43, alpha: 1),
         UIColor(red: 0.98, green: 0.83, blue: 0.63, alpha: 1)),
        (0.5,
         UIColor(red: 0.03, green: 0.05, blue: 0.16, alpha: 1),
         UIColor(red: 0.06, green: 0.10, blue: 0.25, alpha: 1),
         UIColor(red: 0.11, green: 0.15, blue: 0.32, alpha: 1),
         UIColor(red: 0.17, green: 0.21, blue: 0.40, alpha: 1)),
        (0.75,
         UIColor(red: 0.25, green: 0.29, blue: 0.55, alpha: 1),
         UIColor(red: 0.75, green: 0.53, blue: 0.56, alpha: 1),
         UIColor(red: 0.95, green: 0.71, blue: 0.53, alpha: 1),
         UIColor(red: 0.99, green: 0.88, blue: 0.69, alpha: 1)),
        (1.0,
         UIColor(red: 0.25, green: 0.53, blue: 0.82, alpha: 1),
         UIColor(red: 0.56, green: 0.77, blue: 0.93, alpha: 1),
         UIColor(red: 0.81, green: 0.91, blue: 0.97, alpha: 1),
         UIColor(red: 0.95, green: 0.93, blue: 0.88, alpha: 1))
    ]

    // MARK: Lifecycle

    func attach(view: SCNView) {
        self.view = view
        let world = TownBuilder.build()
        self.world = world

        view.scene = world.scene
        view.backgroundColor = UIColor(red: 0.79, green: 0.89, blue: 0.96, alpha: 1)
        view.rendersContinuously = true
        view.isPlaying = true

        let camera = SCNCamera()
        camera.fieldOfView = 60
        camera.zNear = 0.1
        camera.zFar = 500
        cameraNode.camera = camera
        world.scene.rootNode.addChildNode(cameraNode)
        view.pointOfView = cameraNode

        world.scene.fogColor = UIColor(red: 0.95, green: 0.93, blue: 0.88, alpha: 1)
        world.scene.fogStartDistance = 60
        world.scene.fogEndDistance = 140

        loadFieldsFromSettings()
        aiOn = aiSettings.enabled && AIClient.anyReady(aiSettings)

        world.player.group.position = SCNVector3(Float(playerX), 0, Float(playerZ))
        world.player.group.eulerAngles.y = Float(heading)
        updateCamera(instant: true)
        updateDayNight(dt: 0)
        updateVillagers(dt: 0)
        updatePrompt()
        updateClock()
        updateCoords()
        updateNameTag()
        updateAIStatus()
        updateAIBadge()

        loadOpenRouterModels()
        loadNvidiaModels()
        loadHordeModels()
        if !aiSettings.groqKey.isEmpty { loadGroqModels() }

        SoundPlayer.shared.start()

        let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    deinit {
        displayLink?.invalidate()
        aiTask?.cancel()
    }

    @objc private func tick(_ link: CADisplayLink) {
        let dt = min(max(link.targetTimestamp - link.timestamp, 0), 0.1)
        update(dt: dt)
    }

    private func update(dt: Double) {
        guard !settingsOpen else { return }

        if interactCooldown > 0 { interactCooldown = max(0, interactCooldown - dt) }
        if toastTime > 0 {
            toastTime -= dt
            if toastTime <= 0 { toastShown = false }
        }

        time += dt
        movePlayer(dt: dt)
        updateAI()
        updatePrompt()
        updateClock()
        updateCoords()
        updateAIStatus()
        updateAIBadge()
        updateVillagers(dt: dt)
        updateDayNight(dt: dt)
        updateCamera()
        updateNameTag()
    }

    // MARK: Input

    private func bindInput() {}

    @discardableResult
    func keyDown(_ key: UIKeyboardHIDUsage) -> Bool {
        if settingsOpen {
            if key == .keyboardEscape { closeSettings() }
            return false
        }
        switch key {
        case .keyboardF, .keyboardW, .keyboardUpArrow:
            keys.insert(key)
            return true
        case .keyboardB, .keyboardS, .keyboardDownArrow:
            keys.insert(key)
            return true
        case .keyboardL, .keyboardA, .keyboardLeftArrow:
            keys.insert(key)
            return true
        case .keyboardR, .keyboardD, .keyboardRightArrow:
            keys.insert(key)
            return true
        case .keyboardE, .spacebar:
            keys.insert(key)
            tryInteract()
            return true
        case .keyboardEscape:
            openSettings()
            return true
        default:
            return false
        }
    }

    func keyUp(_ key: UIKeyboardHIDUsage) {
        keys.remove(key)
    }

    func setTouch(_ move: MoveDirection, _ pressed: Bool) {
        switch move {
        case .forward: touchForward = pressed
        case .back: touchBack = pressed
        case .left: touchLeft = pressed
        case .right: touchRight = pressed
        }
    }

    func interactTouch() {
        tryInteract()
    }

    private func readInput() -> (forward: Bool, back: Bool, left: Bool, right: Bool) {
        if aiOn {
            if let command = aiCommand, time < command.until {
                return (command.action == "F", command.action == "B", command.action == "L", command.action == "R")
            }
            return (false, false, false, false)
        }
        let held = keys
        return (
            held.contains(.keyboardF) || held.contains(.keyboardW) || held.contains(.keyboardUpArrow) || touchForward,
            held.contains(.keyboardB) || held.contains(.keyboardS) || held.contains(.keyboardDownArrow) || touchBack,
            held.contains(.keyboardL) || held.contains(.keyboardA) || held.contains(.keyboardLeftArrow) || touchLeft,
            held.contains(.keyboardR) || held.contains(.keyboardD) || held.contains(.keyboardRightArrow) || touchRight
        )
    }

    // MARK: The courier

    private func updateAngle(_ angle: Double) -> Double {
        var value = angle
        while value > .pi { value -= 2 * .pi }
        while value < -.pi { value += 2 * .pi }
        return value
    }

    private func collides(_ x: Double, _ z: Double, radius: Double) -> Bool {
        if abs(x) > Self.bound || abs(z) > Self.bound { return true }
        guard let world else { return true }
        for box in world.obstacles {
            if abs(x - box.x) < box.hx + radius && abs(z - box.z) < box.hz + radius {
                return true
            }
        }
        return false
    }

    private func step(_ dx: Double, _ dz: Double) {
        let nextX = playerX + dx
        if !collides(nextX, playerZ, radius: Self.playerRadius) { playerX = nextX }
        let nextZ = playerZ + dz
        if !collides(playerX, nextZ, radius: Self.playerRadius) { playerZ = nextZ }
    }

    private func movePlayer(dt: Double) {
        let input = readInput()
        // An AI letter lasts exactly its own time: stop the last frame's move at
        // the letter's end, so the steps always land on the map's coordinates.
        var stepTime = dt
        if aiOn, let command = aiCommand {
            stepTime = min(dt, max(0, command.until - time))
        }
        let turn = (input.left ? 1 : 0) - (input.right ? 1 : 0)
        let move = (input.forward ? 1 : 0) - (input.back ? 1 : 0)

        if turn != 0 {
            heading = updateAngle(heading + Double(turn) * Self.turnSpeed * stepTime)
        }

        var speed = 0.0
        if move != 0 {
            speed = move > 0 ? Self.walkSpeed : -Self.backSpeed
            var travel = speed * stepTime
            var landed = false
            if aiOn && move > 0 {
                let stopped = stopAtThing(travel)
                travel = stopped.travel
                landed = stopped.landed
            }
            step(sin(heading) * travel, cos(heading) * travel)
            if landed, aiCommand != nil {
                aiCommand = nil
                aiStepAt = time + 0.1
            }
        }

        if speed != 0 {
            stepDistance += abs(speed) * dt
            if stepDistance >= 1 {
                stepDistance = 0
                SoundPlayer.shared.footstep()
            }
        } else {
            stepDistance = 0
        }

        guard let world else { return }
        world.player.group.position = SCNVector3(Float(playerX), 0, Float(playerZ))
        world.player.group.eulerAngles.y = Float(heading)
        world.player.animate(dt: dt, speed: speed)
        world.shadow.position = SCNVector3(Float(playerX), 0.13, Float(playerZ))
    }

    /// Stops a forward step dead at a thing when the path ahead passes within
    /// reach of it, instead of striding straight past.
    private func stopAtThing(_ travel: Double) -> (travel: Double, landed: Bool) {
        guard let world else { return (travel, false) }
        let fx = sin(heading)
        let fz = cos(heading)
        var best = travel
        for place in world.places {
            let dx = place.x - playerX
            let dz = place.z - playerZ
            let ahead = dx * fx + dz * fz
            if ahead <= 0 || ahead >= best { continue }
            let side = abs(dx * fz - dz * fx)
            if side > Self.stopAhead { continue }
            best = ahead
        }
        return best < travel ? (best, true) : (travel, false)
    }

    /// The closest thing to visit, with its distance.
    private func nearestThing() -> (index: Int, place: Place, distance: Double)? {
        guard let world else { return nil }
        var best: (Int, Place, Double)?
        for (index, place) in world.places.enumerated() {
            let distance = hypot(place.x - playerX, place.z - playerZ)
            if best == nil || distance < best!.2 {
                best = (index, place, distance)
            }
        }
        return best
    }

    private func tryInteract() {
        guard !settingsOpen, interactCooldown <= 0 else { return }
        interactCooldown = 0.45

        guard let near = nearestThing(), near.distance <= Self.interactRange else { return }
        let place = near.place
        if !visitedIndexes.contains(near.index) {
            visitedIndexes.insert(near.index)
            visited = visitedIndexes.count
            UIImpactFeedbackGenerator(style: place.kind == .play ? .medium : .light).impactOccurred()
            if place.kind == .play {
                SoundPlayer.shared.chime()
            } else {
                SoundPlayer.shared.footstep()
            }
            showToast(place.say)
        } else {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            showToast("Still at the \(place.name) — nothing new here, try somewhere else!")
        }

        aiCommand = nil
        scheduleAI(0.35)
        updatePrompt()
    }

    // MARK: Villagers

    private func updateVillagers(dt: Double) {
        guard let world else { return }
        for villager in world.villagers {
            let target = villager.toEnd ? villager.end : villager.start
            let dx = target.x - villager.x
            let dz = target.z - villager.z
            let distance = hypot(dx, dz)
            let toCourier = hypot(villager.x - playerX, villager.z - playerZ)
            let stopped = toCourier < 1.5

            if !stopped {
                if distance <= 0.15 {
                    villager.toEnd.toggle()
                } else {
                    let move = min(distance, villager.speed * dt)
                    villager.x += dx / distance * move
                    villager.z += dz / distance * move
                    villager.heading = atan2(dx, dz)
                    villager.phase += dt * 6.5
                }
            }

            let swing = stopped ? 0 : sin(villager.phase) * 0.55
            villager.legs[0].eulerAngles.x = Float(swing)
            villager.legs[1].eulerAngles.x = Float(-swing)
            villager.arms[0].eulerAngles.x = Float(-swing * 0.8)
            villager.arms[1].eulerAngles.x = Float(swing * 0.8)
            villager.rig.position.y = stopped ? 0 : Float(abs(sin(villager.phase)) * 0.04)

            villager.node.position = SCNVector3(Float(villager.x), 0.1, Float(villager.z))
            villager.node.eulerAngles.y = Float(
                stopped ? atan2(playerX - villager.x, playerZ - villager.z) : villager.heading
            )
        }
    }

    // MARK: Day and night

    private func mix(_ a: UIColor, _ b: UIColor, _ t: Double) -> UIColor {
        var ar: CGFloat = 0, ag: CGFloat = 0, ab: CGFloat = 0, aa: CGFloat = 0
        var br: CGFloat = 0, bg: CGFloat = 0, bb: CGFloat = 0, ba: CGFloat = 0
        _ = a.getRed(&ar, green: &ag, blue: &ab, alpha: &aa)
        _ = b.getRed(&br, green: &bg, blue: &bb, alpha: &ba)
        let k = CGFloat(min(1, max(0, t)))
        return UIColor(
            red: ar + (br - ar) * k,
            green: ag + (bg - ag) * k,
            blue: ab + (bb - ab) * k,
            alpha: aa + (ba - aa) * k
        )
    }

    private func skyImage(top: UIColor, mid: UIColor, low: UIColor, horizon: UIColor) -> UIImage {
        let size = CGSize(width: 16, height: 128)
        return UIGraphicsImageRenderer(size: size).image { context in
            let colors = [top.cgColor, mid.cgColor, low.cgColor, horizon.cgColor] as CFArray
            if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 0.5, 0.82, 1]) {
                context.cgContext.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
            }
        }
    }

    private func sunImage() -> UIImage {
        let size = CGSize(width: 128, height: 128)
        return UIGraphicsImageRenderer(size: size).image { context in
            let colors = [UIColor(red: 1.0, green: 0.97, blue: 0.85, alpha: 1).cgColor, UIColor(red: 1.0, green: 0.97, blue: 0.85, alpha: 0).cgColor] as CFArray
            if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0.3, 1]) {
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                context.cgContext.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: size.width / 2, options: [])
            }
        }
    }

    /// The day and night cycle: the sky moves slowly from bright midday into
    /// dusk and night, then dawn and back, while the sun dims and the street
    /// lamps and windows glow once it gets dark.
    private func updateDayNight(dt: Double) {
        dayTime = (dayTime + dt / Self.dayLength).truncatingRemainder(dividingBy: 1)
        let t = dayTime
        let daylight = (cos(t * .pi * 2) + 1) / 2
        let night = 1 - daylight

        guard let world else { return }

        // Repaint the sky whenever it has moved on a little (about every half
        // second), and once at the start.
        if skyDrawn < 0 || t < skyDrawn || abs(t - skyDrawn) > 0.004 {
            skyDrawn = t
            var index = 0
            while index < Self.skyKeys.count - 2 && t >= Self.skyKeys[index + 1].at { index += 1 }
            let from = Self.skyKeys[index]
            let to = Self.skyKeys[index + 1]
            let k = min(1, max(0, (t - from.at) / max(0.0001, to.at - from.at)))
            let top = mix(from.top, to.top, k)
            let mid = mix(from.mid, to.mid, k)
            let low = mix(from.low, to.low, k)
            let horizon = mix(from.horizon, to.horizon, k)
            world.skyMaterial.diffuse.contents = skyImage(top: top, mid: mid, low: low, horizon: horizon)
            world.sunDiscMaterial.diffuse.contents = sunImage()
            world.sunDiscMaterial.transparency = CGFloat(min(1, max(0, daylight * 1.6 - 0.35)))
            world.scene.background.contents = horizon
            world.scene.fogColor = horizon
        }

        world.ambient.intensity = CGFloat(250 + 750 * daylight)
        world.ambient.color = mix(
            UIColor(red: 0.20, green: 0.27, blue: 0.49, alpha: 1),
            UIColor(red: 0.84, green: 0.93, blue: 1.0, alpha: 1),
            daylight
        )
        world.sun.intensity = CGFloat(150 + 2050 * daylight)
        world.sun.color = mix(
            UIColor(red: 0.66, green: 0.74, blue: 0.94, alpha: 1),
            UIColor(red: 1.0, green: 0.95, blue: 0.85, alpha: 1),
            daylight
        )
        world.cloudMaterial.diffuse.contents = mix(
            UIColor(red: 0.16, green: 0.20, blue: 0.35, alpha: 1),
            UIColor.white,
            daylight
        )
        world.lampBulb.diffuse.contents = mix(
            UIColor(red: 0.81, green: 0.78, blue: 0.71, alpha: 1),
            UIColor(red: 1.0, green: 0.95, blue: 0.69, alpha: 1),
            night
        )
        world.lampHalo.transparency = CGFloat(night * 0.5)
        world.windowGlass.diffuse.contents = mix(
            UIColor(red: 0.66, green: 0.86, blue: 0.94, alpha: 1),
            UIColor(red: 1.0, green: 0.77, blue: 0.42, alpha: 1),
            night
        )
        if let clouds = world.clouds.children.first {
            clouds.position.x = Float(sin(time * 0.02) * 22)
        }
    }

    // MARK: Camera, prompt, clock, coordinates, nametag

    private func updateCamera(instant: Bool = false) {
        let forwardX = sin(heading)
        let forwardZ = cos(heading)
        cameraNode.position = SCNVector3(
            Float(playerX - forwardX * 6.2),
            4.6,
            Float(playerZ - forwardZ * 6.2)
        )
        cameraNode.look(at: SCNVector3(
            Float(playerX + forwardX * 1.6),
            1.35,
            Float(playerZ + forwardZ * 1.6)
        ))
        _ = instant
    }

    private func updatePrompt() {
        var text = ""
        if let near = nearestThing(), near.distance <= Self.interactRange {
            text = "Tap — \(near.place.name)"
        }
        if text != lastPrompt {
            lastPrompt = text
            promptText = text
        }
    }

    private func updateClock() {
        let total = Int(time)
        let text = "\(total / 60):\(String(format: "%02d", total % 60))"
        if text != lastClock {
            lastClock = text
            clockText = text
        }
    }

    private func updateCoords() {
        var text = String(format: "x %.1f · z %.1f", playerX, playerZ)
        if aiOn {
            let playing = aiCommand.map { " \($0.action)" } ?? ""
            text += " · AI moves \(aiQueue.count)\(playing)"
        }
        if text != lastCoords {
            lastCoords = text
            coordsText = text
        }
    }

    private func updateNameTag() {
        let label = aiOn ? aiLabel() : "Courier"
        if label != nameTagText { nameTagText = label }

        guard let view else {
            nameTagVisible = false
            return
        }
        let point = view.projectPoint(SCNVector3(Float(playerX), 2.28, Float(playerZ)))
        let width = view.bounds.width
        let height = view.bounds.height
        let onScreen = point.x > -60 && point.x < Float(width + 60) &&
            point.y > -60 && point.y < Float(height + 60)
        nameTagVisible = onScreen
        if onScreen {
            nameTagPosition = CGPoint(x: CGFloat(point.x), y: CGFloat(point.y))
        }
    }

    private func showToast(_ text: String) {
        toastText = text
        toastShown = true
        toastTime = 2.6
    }

    private func facingName(_ angle: Double) -> String {
        let names = ["north", "east", "south", "west"]
        let bearing = atan2(sin(angle), -cos(angle))
        let index = Int((bearing / (.pi / 2)).rounded())
        return names[((index % 4) + 4) % 4]
    }

    private func directionFor(_ relative: Double) -> String {
        let sector = Int((relative * 180 / .pi / 45).rounded())
        return Self.directions[((sector % 8) + 8) % 8]
    }

    // MARK: The AI

    private func describeState() -> String {
        guard let world else { return "" }
        var lines: [String] = []
        lines.append(
            "YOU: x=\(String(format: "%.1f", playerX)), z=\(String(format: "%.1f", playerZ)), " +
            "facing \(facingName(heading)) (north is -z, south is +z, east is +x, west is -x)"
        )

        if let near = nearestThing() {
            let place = near.place
            let seen = visitedIndexes.contains(near.index)
            if near.distance <= Self.interactRange {
                lines.append(seen
                    ? "AT \(place.name) (\(place.kind == .shop ? "shop" : place.kind == .house ? "house" : "play")) — already visited: E here only repeats the same message, so walk on to a THING that is not marked (visited)"
                    : "AT \(place.name) (\(place.kind == .shop ? "shop" : place.kind == .house ? "house" : "play")) — not visited yet, put E to interact now")
            } else {
                let relative = updateAngle(atan2(place.x - playerX, place.z - playerZ) - heading)
                lines.append("CLOSEST: \(place.name) is \(directionFor(relative)), \(String(format: "%.1f", near.distance)) m away")
            }
        }

        let sensors: [(String, Double)] = [
            ("ahead", 0), ("ahead-left", .pi / 4), ("left", .pi / 2), ("behind-left", .pi * 3 / 4),
            ("behind", .pi), ("behind-right", -.pi * 3 / 4), ("right", -.pi / 2), ("ahead-right", -.pi / 4)
        ]
        let readings = sensors.map { (name, offset) -> String in
            let free = clearDistance(offset)
            return "\(name) \(free >= Self.sensorRange ? "10+" : String(format: "%.1f", free))"
        }
        lines.append("CLEAR (metres you can walk before something blocks you): \(readings.joined(separator: ", "))")

        let boxes = world.obstacles.map { box in
            String(format: "%.1f,%.1f,%.1f,%.1f", box.x, box.z, box.hx, box.hz)
        }
        lines.append("HITBOXES (x, z, half-width, half-depth — don't walk into one: a step that touches a box stops you dead for the rest of that letter. The streets where |x| < 3.2 or |z| < 3.2 are always clear; the town edge is at ±32.5): \(boxes.joined(separator: " | "))")

        let marks = world.places.enumerated().map { (index, place) -> String in
            let kind = place.kind == .shop ? "shop" : place.kind == .house ? "house" : "play"
            let seen = visitedIndexes.contains(index) ? " (visited)" : ""
            return String(format: "%@ %@ %.1f,%.1f%@", place.name, kind, place.x, place.z, seen)
        }
        lines.append("THINGS (name kind x,z — walk to one and put E; (visited) means you have been there): \(marks.joined(separator: " | "))")
        lines.append("Visited \(visitedIndexes.count) of \(world.places.count). You are free to do whatever you want — go and see somewhere new. Reply with letters only.")
        return lines.joined(separator: "\n")
    }

    private func clearDistance(_ offset: Double) -> Double {
        let angle = heading + offset
        let fx = sin(angle)
        let fz = cos(angle)
        var ahead = 0.5
        while ahead <= Self.sensorRange {
            if collides(playerX + fx * ahead, playerZ + fz * ahead, radius: Self.playerRadius) {
                return max(0, ahead - 0.25)
            }
            ahead += 0.25
        }
        return Self.sensorRange
    }

    private func captureView() -> String? {
        guard let view else { return nil }
        let shot = view.snapshot()
        guard shot.size.width > 0, shot.size.height > 0 else { return nil }
        var width = 384.0
        var height = width * shot.size.height / shot.size.width
        if height > 512 {
            height = 512
            width = height * shot.size.width / shot.size.height
        }
        let size = CGSize(width: max(64, width), height: max(64, height))
        let image = UIGraphicsImageRenderer(size: size).image { _ in
            shot.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let data = image.jpegData(compressionQuality: 0.65) else { return nil }
        return "data:image/jpeg;base64,\(data.base64EncodedString())"
    }

    private func aiLabel() -> String {
        switch aiProvider {
        case "openrouter":
            return modelName(aiSettings.openRouterModel, in: openRouterModels, fallback: aiSettings.openRouterModelName)
        case "nvidia":
            return modelName(aiSettings.nvidiaModel, in: nvidiaModels, fallback: aiSettings.nvidiaModelName)
        case "horde":
            return modelName(aiSettings.hordeModel, in: hordeModels, fallback: aiSettings.hordeModelName)
        case "groq":
            return modelName(aiSettings.groqModel, in: groqModels, fallback: aiSettings.groqModelName)
        default:
            if !aiSettings.groqModelName.isEmpty { return aiSettings.groqModelName }
            if !aiSettings.openRouterModelName.isEmpty { return aiSettings.openRouterModelName }
            if !aiSettings.nvidiaModelName.isEmpty { return aiSettings.nvidiaModelName }
            if !aiSettings.hordeModelName.isEmpty { return aiSettings.hordeModelName }
            return "AI"
        }
    }

    private func modelName(_ id: String, in models: [AIModel], fallback: String) -> String {
        if let found = models.first(where: { $0.id == id }) { return found.label }
        if !fallback.isEmpty { return fallback }
        return AIModel.shortName(id)
    }

    private func scheduleAI(_ minDelay: Double = 0.3) {
        let spacing = (aiLastStart + aiMinInterval) - time
        aiNextAt = max(time + minDelay, time + spacing, aiWaitUntil)
    }

    private func updateAI() {
        guard aiOn else { return }

        // A letter that has run its full time is done; clear it so the next
        // letter in the word can start.
        if let command = aiCommand, time >= command.until {
            aiCommand = nil
        }

        // Play the letters the AI sent, one after another.
        if aiCommand == nil, !aiQueue.isEmpty, time >= aiStepAt {
            let action = aiQueue.removeFirst()
            if action == "E" {
                tryInteract()
                aiStepAt = time + 0.25
            } else if let duration = Self.aiDuration[action] {
                aiCommand = (action, time + duration)
                aiStepAt = time + duration + 0.05
            }
        }

        // Let the AI's whole word play out, then prompt for the next move —
        // never sooner than the 6.5 second beat.
        guard aiTask == nil, aiQueue.count <= 1, time >= aiNextAt else { return }

        let settings = currentAISettings()
        let askedAt = CFAbsoluteTimeGetCurrent()
        aiBusy = true
        aiLastStart = time
        aiSeq += 1
        let seq = aiSeq
        let state = describeState()
        let image = captureView()
        let cool = aiCool
        let now = time

        aiTask = Task { [weak self] in
            do {
                let result = try await AIClient.requestAction(
                    settings: settings, state: state, image: image, cool: cool, now: now
                )
                guard let self, seq == self.aiSeq else { return }
                self.aiBusy = false
                self.aiTask = nil
                self.aiProvider = result.provider
                self.aiLastTime = max(0, CFAbsoluteTimeGetCurrent() - askedAt)
                self.aiLastReply = result.actions.isEmpty
                    ? (result.reply.isEmpty ? "(nothing)" : "(no letter: \(String(result.reply.prefix(28))))")
                    : String(result.actions)
                self.aiError = ""
                self.aiMinInterval = max(Self.aiMinInterval, self.aiMinInterval - 0.1)
                self.aiWaitUntil = result.wait > 0 ? self.time + result.wait : 0
                if let limited = result.limited {
                    self.aiCool[limited.provider] = self.time + limited.seconds
                }
                if !result.actions.isEmpty {
                    self.aiQueue = result.actions
                }
                if self.aiWaitUntil > 0 {
                    self.aiNextAt = max(self.time + 0.3, self.aiWaitUntil)
                } else {
                    self.scheduleAI(0.05)
                }
                self.updateAIStatus()
                self.updateAIBadge()
            } catch let error as AIRequestError {
                guard let self, seq == self.aiSeq else { return }
                self.aiBusy = false
                self.aiTask = nil
                if let retry = error.retryAfter {
                    self.aiMinInterval = min(15, self.aiMinInterval + 1)
                    self.aiNextAt = self.time + retry
                } else {
                    self.scheduleAI(0.3)
                }
                self.aiError = error.message
                self.updateAIStatus()
            } catch {
                guard let self, seq == self.aiSeq else { return }
                self.aiBusy = false
                self.aiTask = nil
                self.aiError = error.localizedDescription
                self.scheduleAI(3)
                self.updateAIStatus()
            }
        }
    }

    private func updateAIStatus() {
        guard aiOn || !aiError.isEmpty else {
            if aiStatusText != nil { aiStatusText = nil }
            return
        }
        let text: String
        if !aiError.isEmpty {
            text = "AI: \(aiError)"
        } else {
            let via = aiProvider.isEmpty ? "" : " via \(Self.providerNames[aiProvider] ?? aiProvider)"
            var status = "AI\(via) is driving"
            if aiBusy {
                status += " · asking… \(Int(max(0, time - aiLastStart)))s"
            } else if !aiLastReply.isEmpty {
                status += " · last \(aiLastReply)"
            }
            text = status
        }
        if text != aiStatusText { aiStatusText = text }
    }

    private func updateAIBadge() {
        guard aiOn, !aiLastReply.isEmpty else {
            if aiBadgeText != nil { aiBadgeText = nil }
            return
        }
        let seconds = aiLastTime > 0 ? " · \(String(format: "%.1f", aiLastTime))s" : ""
        let text = "AI chose \(aiLastReply)\(seconds)"
        if text != aiBadgeText { aiBadgeText = text }
    }

    // MARK: AI settings

    private func loadFieldsFromSettings() {
        groqKey = aiSettings.groqKey
        groqModel = aiSettings.groqModel
        groqOn = aiSettings.groqOn
        openRouterKey = aiSettings.openRouterKey
        openRouterModel = aiSettings.openRouterModel
        openRouterOn = aiSettings.openRouterOn
        nvidiaKey = aiSettings.nvidiaKey
        nvidiaModel = aiSettings.nvidiaModel
        nvidiaOn = aiSettings.nvidiaOn
        hordeKey = aiSettings.hordeKey
        hordeModel = aiSettings.hordeModel
        hordeOn = aiSettings.hordeOn
        enabled = aiSettings.enabled
    }

    private func currentAISettings() -> AISettings {
        {
            var settings = aiSettings
            settings.enabled = enabled
            settings.groqOn = groqOn
            settings.openRouterOn = openRouterOn
            settings.nvidiaOn = nvidiaOn
            settings.hordeOn = hordeOn
            settings.groqKey = groqKey
            settings.groqModel = groqModel
            settings.openRouterKey = openRouterKey
            settings.openRouterModel = openRouterModel
            settings.nvidiaKey = nvidiaKey
            settings.nvidiaModel = nvidiaModel
            settings.hordeKey = hordeKey
            settings.hordeModel = hordeModel
            settings.groqModelName = modelName(groqModel, in: groqModels, fallback: aiSettings.groqModelName)
            settings.openRouterModelName = modelName(openRouterModel, in: openRouterModels, fallback: aiSettings.openRouterModelName)
            settings.nvidiaModelName = modelName(nvidiaModel, in: nvidiaModels, fallback: aiSettings.nvidiaModelName)
            settings.hordeModelName = modelName(hordeModel, in: hordeModels, fallback: aiSettings.hordeModelName)
            return settings
        }()
    }

    private func selectIfNeeded(_ model: String, in models: [AIModel]) -> String {
        if models.contains(where: { $0.id == model }) { return model }
        return models.first?.id ?? model
    }

    func openSettings() {
        settingsOpen = true
        keys.removeAll()
        loadFieldsFromSettings()
        settingsStatus = ""
        ensureValidSelections()
        loadGroqModels()
        loadOpenRouterModels()
        loadNvidiaModels()
        loadHordeModels()
    }

    func closeSettings() {
        settingsOpen = false
    }

    private func ensureValidSelections() {
        groqModel = selectIfNeeded(groqModel, in: groqModels)
        openRouterModel = selectIfNeeded(openRouterModel, in: openRouterModels)
        nvidiaModel = selectIfNeeded(nvidiaModel, in: nvidiaModels)
        hordeModel = selectIfNeeded(hordeModel, in: hordeModels)
    }

    func reloadModels() {
        loadGroqModels(force: true)
        loadOpenRouterModels(force: true)
        loadNvidiaModels(force: true)
        loadHordeModels(force: true)
    }

    func loadGroqModels(force: Bool = false) {
        let key = groqKey.trimmingCharacters(in: .whitespaces)
        guard !key.isEmpty, !groqLoading, force || key != groqKeyLoaded else { return }
        groqLoading = true
        groqKeyLoaded = key
        Task { [weak self] in
            let models = await AIClient.fetchGroqModels(key: key)
            guard let self else { return }
            self.groqLoading = false
            guard !models.isEmpty else { return }
            self.groqModels = models
            self.groqModel = self.selectIfNeeded(self.groqModel, in: models)
        }
    }

    func loadOpenRouterModels(force: Bool = false) {
        guard !openRouterLoading, force || !openRouterLoaded else { return }
        openRouterLoading = true
        Task { [weak self] in
            let models = await AIClient.fetchOpenRouterModels()
            guard let self else { return }
            self.openRouterLoading = false
            self.openRouterLoaded = true
            guard !models.isEmpty else { return }
            self.openRouterModels = models
            self.openRouterModel = self.selectIfNeeded(self.openRouterModel, in: models)
        }
    }

    func loadNvidiaModels(force: Bool = false) {
        let key = nvidiaKey.trimmingCharacters(in: .whitespaces)
        guard !key.isEmpty, !nvidiaLoading, force || key != nvidiaKeyLoaded else { return }
        nvidiaLoading = true
        nvidiaKeyLoaded = key
        Task { [weak self] in
            let models = await AIClient.fetchNvidiaModels(key: key)
            guard let self else { return }
            self.nvidiaLoading = false
            guard !models.isEmpty else { return }
            self.nvidiaModels = models
            self.nvidiaModel = self.selectIfNeeded(self.nvidiaModel, in: models)
        }
    }

    func loadHordeModels(force: Bool = false) {
        let key = hordeKey.trimmingCharacters(in: .whitespaces)
        guard !hordeLoading, force || key != hordeKeyLoaded else { return }
        hordeLoading = true
        hordeKeyLoaded = key
        Task { [weak self] in
            let models = await AIClient.fetchHordeModels(key: key)
            guard let self else { return }
            self.hordeLoading = false
            guard !models.isEmpty else {
                if self.settingsOpen && self.settingsStatus.isEmpty {
                    self.settingsStatus = "AI Horde listed no models right now."
                }
                return
            }
            self.hordeModels = models
            self.hordeModel = self.selectIfNeeded(self.hordeModel, in: models)
        }
    }

    func saveAISettings() {
        aiSettings = currentAISettings()
        aiSettings.save()

        let anyOn = groqOn || openRouterOn || hordeOn
        let anyReady = AIClient.anyReady(aiSettings)
        let missing = enabled && !anyReady
        aiOn = enabled && anyReady
        aiError = missing
            ? (anyOn ? "Add a key and model for one of the AI providers you keep on." : "Turn at least one AI provider back on.")
            : ""
        aiCommand = nil
        aiQueue = []
        aiStepAt = 0
        aiLastReply = ""
        aiSeq += 1
        aiTask?.cancel()
        aiTask = nil
        aiBusy = false
        aiLastStart = -100
        aiWaitUntil = 0
        aiNextAt = time

        closeSettings()
        updateAIStatus()
        updateAIBadge()
        showToast(aiOn ? "\(aiLabel()) is driving" : (missing ? "Add an AI key" : "Manual control"))
    }

    func toggleAI() {
        if aiOn {
            aiOn = false
            aiCommand = nil
            aiQueue = []
            aiError = ""
            updateAIStatus()
            updateAIBadge()
            showToast("Manual control")
            return
        }
        let settings = currentAISettings()
        guard AIClient.anyReady(settings) else {
            openSettings()
            return
        }
        aiOn = true
        aiError = ""
        aiCommand = nil
        aiQueue = []
        aiStepAt = 0
        aiLastReply = ""
        aiLastStart = -100
        aiWaitUntil = 0
        aiNextAt = time
        updateAIStatus()
        updateAIBadge()
        showToast("\(aiLabel()) is driving")
    }

    func testAI() {
        let settings = currentAISettings()
        let anyOn = settings.groqOn || settings.openRouterOn || settings.hordeOn
        if !anyOn {
            settingsStatus = "Turn at least one AI provider back on."
            return
        }
        guard AIClient.anyReady(settings) else {
            settingsStatus = "Add a key and model for one of the AI providers you keep on."
            return
        }
        settingsStatus = "Asking the AI what it would do…"
        let state = describeState()
        let image = captureView()
        let now = time
        Task { [weak self] in
            do {
                let result = try await AIClient.requestAction(
                    settings: settings, state: state, image: image, cool: [:], now: now
                )
                guard let self else { return }
                let name = Self.providerNames[result.provider] ?? "The AI"
                self.settingsStatus = result.actions.isEmpty
                    ? "Connected via \(name), but the reply was not one of F, B, L, R, E."
                    : "Connected via \(name). It looked at the town and replied \"\(String(result.actions))\"."
            } catch let error as AIRequestError {
                guard let self else { return }
                self.settingsStatus = error.message
            } catch {
                guard let self else { return }
                self.settingsStatus = error.localizedDescription
            }
        }
    }
}

enum MoveDirection {
    case forward, back, left, right
}
