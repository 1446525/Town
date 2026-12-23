import SceneKit
import UIKit

struct Place {
    enum Kind { case shop, house, play }
    let name: String
    let kind: Kind
    let x: Double
    let z: Double
    let say: String
}

final class Villager {
    let node: SCNNode
    let rig: SCNNode
    let legs: [SCNNode]
    let arms: [SCNNode]
    let start: (x: Double, z: Double)
    let end: (x: Double, z: Double)
    var x: Double
    var z: Double
    var heading: Double
    var toEnd = true
    var phase: Double = 0
    let speed = 1.1

    init(node: SCNNode, rig: SCNNode, legs: [SCNNode], arms: [SCNNode],
         start: (x: Double, z: Double), end: (x: Double, z: Double)) {
        self.node = node
        self.rig = rig
        self.legs = legs
        self.arms = arms
        self.start = start
        self.end = end
        self.x = start.x
        self.z = start.z
        self.heading = atan2(end.x - start.x, end.z - start.z)
    }
}

final class PlayerRig {
    let group: SCNNode
    let rig: SCNNode
    let legs: [SCNNode]
    let arms: [SCNNode]
    private var phase: Double = 0

    init(group: SCNNode, rig: SCNNode, legs: [SCNNode], arms: [SCNNode]) {
        self.group = group
        self.rig = rig
        self.legs = legs
        self.arms = arms
    }

    /// Swings the limbs while walking and settles them when standing still.
    func animate(dt: Double, speed: Double) {
        let amount = min(abs(speed) / 3.4, 1)
        if amount > 0.04 {
            phase += dt * (7 + amount * 3)
            let swing = sin(phase) * 0.62 * amount
            legs[0].eulerAngles.x = Float(swing)
            legs[1].eulerAngles.x = Float(-swing)
            arms[0].eulerAngles.x = Float(-swing * 0.85)
            arms[1].eulerAngles.x = Float(swing * 0.85)
            rig.position.y = Float(abs(sin(phase)) * 0.05 * amount)
            rig.eulerAngles.x = Float(-0.06 * amount * (speed < 0 ? -1 : 1))
        } else {
            let settle = CGFloat(exp(-dt * 12))
            phase = 0
            for limb in legs + arms { limb.eulerAngles.x *= Float(settle) }
            rig.position.y *= Float(settle)
            rig.eulerAngles.x *= Float(settle)
        }
    }
}

struct Obstacle {
    let x: Double
    let z: Double
    let hx: Double
    let hz: Double
}

struct TownWorld {
    let scene: SCNScene
    let ambient: SCNLight
    let sun: SCNLight
    let sunNode: SCNNode
    let skyNode: SCNNode
    let skyMaterial: SCNMaterial
    let sunDiscMaterial: SCNMaterial
    let clouds: SCNNode
    let cloudMaterial: SCNMaterial
    let lampBulb: SCNMaterial
    let lampHalo: SCNMaterial
    let windowGlass: SCNMaterial
    let player: PlayerRig
    let shadow: SCNNode
    let villagers: [Villager]
    let places: [Place]
    let obstacles: [Obstacle]
}

/// Builds the whole town from SceneKit primitives: streets, sidewalks, shops,
/// houses, the playground, trees, lamps, the sky, and the courier with the
/// villagers.
enum TownBuilder {
    static let groundSize: CGFloat = 96
    static let roadHalf: CGFloat = 3.2
    static let walkHalf: CGFloat = 5.2
    static let shopWidth: CGFloat = 4.4
    static let shopDepth: CGFloat = 3.6
    static let houseWidth: CGFloat = 5.0
    static let houseDepth: CGFloat = 4.2

    static let shopDefs: [(name: String, x: Double, z: Double, rot: Double, awning: UIColor, say: String)] = [
        ("Bakery", -10, -8, 0, UIColor(red: 0.85, green: 0.31, blue: 0.31, alpha: 1), "You buy a warm bun from the Bakery — mmm."),
        ("Grocery", 10, -8, 0, UIColor(red: 0.25, green: 0.62, blue: 0.30, alpha: 1), "You grab a cold juice at the Grocery."),
        ("Café", 10, 10, .pi, UIColor(red: 0.18, green: 0.44, blue: 0.71, alpha: 1), "You sip a hot chocolate at the Café."),
        ("Bookshop", -10, 10, .pi, UIColor(red: 0.48, green: 0.36, blue: 0.77, alpha: 1), "You flip through a comic at the Bookshop."),
        ("Store", -22, -8, 0, UIColor(red: 0.95, green: 0.63, blue: 0.24, alpha: 1), "You wander the Store and try on a silly hat.")
    ]

    static let houseDefs: [(name: String, x: Double, z: Double, rot: Double, wall: UIColor, roof: UIColor, say: String)] = [
        ("Maple House", -20, -16, 0, UIColor(red: 0.95, green: 0.89, blue: 0.76, alpha: 1), UIColor(red: 0.72, green: 0.26, blue: 0.18, alpha: 1), "You knock at Maple House — a cat peers out of the window."),
        ("Birch House", -12, -22, .pi, UIColor(red: 0.91, green: 0.86, blue: 0.76, alpha: 1), UIColor(red: 0.25, green: 0.42, blue: 0.62, alpha: 1), "You knock at Birch House — someone is baking cookies inside."),
        ("Cedar House", 20, -16, 0, UIColor(red: 0.94, green: 0.85, blue: 0.78, alpha: 1), UIColor(red: 0.54, green: 0.29, blue: 0.18, alpha: 1), "You knock at Cedar House — a dog barks hello."),
        ("Elm House", 12, -22, .pi, UIColor(red: 0.87, green: 0.90, blue: 0.94, alpha: 1), UIColor(red: 0.66, green: 0.27, blue: 0.18, alpha: 1), "You knock at Elm House — a radio is playing jazz."),
        ("Pine House", -20, 18, .pi, UIColor(red: 0.95, green: 0.89, blue: 0.76, alpha: 1), UIColor(red: 0.18, green: 0.48, blue: 0.36, alpha: 1), "You knock at Pine House — a kid peeks out and giggles."),
        ("Oak House", -12, 24, 0, UIColor(red: 0.94, green: 0.85, blue: 0.78, alpha: 1), UIColor(red: 0.43, green: 0.29, blue: 0.18, alpha: 1), "You knock at Oak House — the kettle whistles inside."),
        ("Willow House", 20, 18, .pi, UIColor(red: 0.87, green: 0.90, blue: 0.94, alpha: 1), UIColor(red: 0.25, green: 0.42, blue: 0.62, alpha: 1), "You knock at Willow House — someone waves from upstairs."),
        ("Ash House", 12, 24, 0, UIColor(red: 0.91, green: 0.86, blue: 0.76, alpha: 1), UIColor(red: 0.72, green: 0.26, blue: 0.18, alpha: 1), "You knock at Ash House — a parrot squawks \"hello!\"")
    ]

    // MARK: Helpers

    private static func image(_ width: Int, _ height: Int, _ draw: (CGContext, CGSize) -> Void) -> UIImage {
        let size = CGSize(width: width, height: height)
        return UIGraphicsImageRenderer(size: size).image { context in
            draw(context.cgContext, size)
        }
    }

    private static func speckle(_ context: CGContext, _ size: CGSize, _ count: Int, _ colors: [UIColor], _ seed: UInt32) {
        var state = seed
        func next() -> CGFloat {
            state = state &* 1664525 &+ 1013904223
            return CGFloat(state) / CGFloat(UInt32.max)
        }
        for _ in 0..<count {
            let colorIndex = min(colors.count - 1, Int(next() * CGFloat(colors.count)))
            let x = next() * size.width
            let y = next() * size.height
            let length = 1 + next() * 3.5
            context.setFillColor(colors[colorIndex].cgColor)
            context.fill(CGRect(x: x, y: y, width: length, height: length))
        }
    }

    private static func gradientImage(_ colors: [UIColor], locations: [CGFloat], width: Int = 16, height: Int = 256) -> UIImage {
        image(width, height) { context, size in
            let cgColors = colors.map { $0.cgColor } as CFArray
            guard let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: cgColors, locations: locations) else { return }
            context.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
        }
    }

    private static func constantMaterial(_ content: Any, doubleSided: Bool = false) -> SCNMaterial {
        let material = SCNMaterial()
        material.lightingModel = .constant
        material.diffuse.contents = content
        material.isDoubleSided = doubleSided
        return material
    }

    private static func boxNode(_ width: CGFloat, _ height: CGFloat, _ length: CGFloat, _ material: SCNMaterial) -> SCNNode {
        let geometry = SCNBox(width: width, height: height, length: length, chamferRadius: 0)
        geometry.firstMaterial = material
        return SCNNode(geometry: geometry)
    }

    private static func cylinderNode(_ radius: CGFloat, _ height: CGFloat, _ material: SCNMaterial, segments: Int = 12) -> SCNNode {
        let geometry = SCNCylinder(radius: radius, height: height)
        geometry.radialSegmentCount = segments
        geometry.firstMaterial = material
        return SCNNode(geometry: geometry)
    }

    private static func sphereNode(_ radius: CGFloat, _ material: SCNMaterial) -> SCNNode {
        let geometry = SCNSphere(radius: radius)
        geometry.segmentCount = 12
        geometry.firstMaterial = material
        return SCNNode(geometry: geometry)
    }

    @discardableResult
    private static func place(_ node: SCNNode, _ x: Double, _ y: Double, _ z: Double, rotY: Double = 0, in parent: SCNNode) -> SCNNode {
        node.position = SCNVector3(Float(x), Float(y), Float(z))
        node.eulerAngles.y = Float(rotY)
        parent.addChildNode(node)
        return node
    }

    private static func shopSignImage(_ name: String, _ accent: UIColor) -> UIImage {
        image(320, 72) { context, size in
            context.setFillColor(UIColor(red: 0.11, green: 0.13, blue: 0.15, alpha: 1).cgColor)
            context.fill(CGRect(origin: .zero, size: size))
            context.setStrokeColor(accent.cgColor)
            context.setLineWidth(8)
            context.stroke(CGRect(x: 4, y: 4, width: size.width - 8, height: size.height - 8))
            let text = NSAttributedString(string: name, attributes: [
                .font: UIFont.systemFont(ofSize: 40, weight: .bold),
                .foregroundColor: UIColor.white
            ])
            let textSize = text.size()
            text.draw(at: CGPoint(x: (size.width - textSize.width) / 2, y: (size.height - textSize.height) / 2))
        }
    }

    // MARK: The town

    static func build() -> TownWorld {
        let scene = SCNScene()
        let root = scene.rootNode

        // Light: a sky-blue fill and a warm sun, both dimmed at night.
        let ambient = SCNLight()
        ambient.type = .ambient
        ambient.color = UIColor(red: 0.84, green: 0.93, blue: 1.0, alpha: 1)
        ambient.intensity = 700
        let ambientNode = SCNNode()
        ambientNode.light = ambient
        root.addChildNode(ambientNode)

        let sun = SCNLight()
        sun.type = .directional
        sun.color = UIColor(red: 1.0, green: 0.95, blue: 0.85, alpha: 1)
        sun.intensity = 2200
        let sunNode = SCNNode()
        sunNode.light = sun
        sunNode.eulerAngles = SCNVector3(-0.9, 0.5, 0)
        root.addChildNode(sunNode)

        // The sky dome, painted through the day and night.
        let skyMaterial = constantMaterial(UIColor.clear, doubleSided: true)
        skyMaterial.writesToDepthBuffer = false
        let skyGeometry = SCNSphere(radius: 180)
        skyGeometry.segmentCount = 24
        skyGeometry.firstMaterial = skyMaterial
        let skyNode = SCNNode(geometry: skyGeometry)
        root.addChildNode(skyNode)

        // The sun disc up in the sky.
        let sunDiscMaterial = constantMaterial(UIColor.clear)
        sunDiscMaterial.blendMode = .add
        sunDiscMaterial.writesToDepthBuffer = false
        let sunDiscGeometry = SCNPlane(width: 22, height: 22)
        sunDiscGeometry.firstMaterial = sunDiscMaterial
        let sunDisc = SCNNode(geometry: sunDiscGeometry)
        sunDisc.position = SCNVector3(90, 120, 50)
        sunDisc.look(at: SCNVector3Zero)
        root.addChildNode(sunDisc)

        // Clouds that drift by.
        let cloudMaterial = constantMaterial(UIColor.white)
        cloudMaterial.writesToDepthBuffer = false
        let clouds = SCNNode()
        let puffs: [(Float, Float, Float, Float)] = [
            (-40, 52, -70, 9), (-30, 54, -72, 7), (-48, 53, -68, 6),
            (30, 60, -80, 10), (40, 62, -82, 8), (22, 59, -78, 6),
            (-70, 46, 20, 8), (-62, 48, 24, 6), (64, 50, 30, 8), (56, 52, 34, 6)
        ]
        for (x, y, z, size) in puffs {
            let puff = sphereNode(0.5, cloudMaterial)
            puff.scale = SCNVector3(Float(size), Float(size * 0.42), Float(size * 0.8))
            puff.position = SCNVector3(x, y, z)
            clouds.addChildNode(puff)
        }
        root.addChildNode(clouds)

        // Everything metallic, glassy and painted is shared.
        let grassMaterial = SCNMaterial()
        grassMaterial.lightingModel = .blinn
        grassMaterial.diffuse.contents = image(128, 128) { context, size in
            context.setFillColor(UIColor(red: 0.435, green: 0.682, blue: 0.384, alpha: 1).cgColor)
            context.fill(CGRect(origin: .zero, size: size))
            speckle(context, size, 900, [UIColor(red: 0.39, green: 0.64, blue: 0.34, alpha: 1), UIColor(red: 0.49, green: 0.73, blue: 0.43, alpha: 1), UIColor(red: 0.56, green: 0.78, blue: 0.49, alpha: 1)], 11)
        }
        grassMaterial.diffuse.wrapS = .repeat
        grassMaterial.diffuse.wrapT = .repeat
        grassMaterial.diffuse.contentsTransform = SCNMatrix4MakeScale(22, 22, 1)
        grassMaterial.isDoubleSided = false

        let pavingMaterial = SCNMaterial()
        pavingMaterial.lightingModel = .blinn
        pavingMaterial.diffuse.contents = image(64, 64) { context, size in
            context.setFillColor(UIColor(red: 0.77, green: 0.80, blue: 0.83, alpha: 1).cgColor)
            context.fill(CGRect(origin: .zero, size: size))
            speckle(context, size, 80, [UIColor(red: 0.72, green: 0.75, blue: 0.78, alpha: 1), UIColor(red: 0.82, green: 0.84, blue: 0.87, alpha: 1)], 31)
            context.setStrokeColor(UIColor(red: 0.60, green: 0.63, blue: 0.67, alpha: 1).cgColor)
            context.setLineWidth(2)
            context.stroke(CGRect(x: 1, y: 1, width: size.width - 2, height: size.height - 2))
        }
        pavingMaterial.diffuse.wrapS = .repeat
        pavingMaterial.diffuse.wrapT = .repeat

        let pavingAlongMaterial = SCNMaterial()
        pavingAlongMaterial.lightingModel = .blinn
        pavingAlongMaterial.diffuse.contents = pavingMaterial.diffuse.contents
        pavingAlongMaterial.diffuse.wrapS = .repeat
        pavingAlongMaterial.diffuse.wrapT = .repeat
        pavingAlongMaterial.diffuse.contentsTransform = SCNMatrix4MakeScale(48, 1, 1)

        let pavingAcrossMaterial = SCNMaterial()
        pavingAcrossMaterial.lightingModel = .blinn
        pavingAcrossMaterial.diffuse.contents = pavingMaterial.diffuse.contents
        pavingAcrossMaterial.diffuse.wrapS = .repeat
        pavingAcrossMaterial.diffuse.wrapT = .repeat
        pavingAcrossMaterial.diffuse.contentsTransform = SCNMatrix4MakeScale(1, 21, 1)

        // The road's dashes and edge lines run along the texture's height, which
        // maps along the length of the road box.
        let roadTexture = image(64, 128) { context, size in
            context.setFillColor(UIColor(red: 0.23, green: 0.255, blue: 0.294, alpha: 1).cgColor)
            context.fill(CGRect(origin: .zero, size: size))
            speckle(context, size, 180, [UIColor(red: 0.20, green: 0.23, blue: 0.26, alpha: 1), UIColor(red: 0.27, green: 0.30, blue: 0.34, alpha: 1)], 41)
            context.setFillColor(UIColor(red: 0.87, green: 0.89, blue: 0.92, alpha: 1).cgColor)
            context.fill(CGRect(x: 2, y: 0, width: 1.5, height: size.height))
            context.fill(CGRect(x: size.width - 3.5, y: 0, width: 1.5, height: size.height))
            context.setFillColor(UIColor(red: 0.95, green: 0.76, blue: 0.24, alpha: 1).cgColor)
            context.fill(CGRect(x: size.width / 2 - 1.5, y: 10, width: 3, height: 70))
        }
        let roadMaterial = SCNMaterial()
        roadMaterial.lightingModel = .blinn
        roadMaterial.diffuse.contents = roadTexture
        roadMaterial.diffuse.wrapS = .repeat
        roadMaterial.diffuse.wrapT = .repeat
        roadMaterial.diffuse.contentsTransform = SCNMatrix4MakeScale(1, 12, 1)

        let whiteMaterial = SCNMaterial()
        whiteMaterial.lightingModel = .blinn
        whiteMaterial.diffuse.contents = UIColor(red: 0.91, green: 0.93, blue: 0.94, alpha: 1)

        let glass = SCNMaterial()
        glass.lightingModel = .constant
        glass.diffuse.contents = UIColor(red: 0.66, green: 0.86, blue: 0.94, alpha: 1)
        let doorMaterial = SCNMaterial()
        doorMaterial.lightingModel = .blinn
        doorMaterial.diffuse.contents = UIColor(red: 0.20, green: 0.31, blue: 0.49, alpha: 1)
        let slateMaterial = SCNMaterial()
        slateMaterial.lightingModel = .blinn
        slateMaterial.diffuse.contents = UIColor(red: 0.29, green: 0.33, blue: 0.41, alpha: 1)
        let plasterMaterial = SCNMaterial()
        plasterMaterial.lightingModel = .blinn
        plasterMaterial.diffuse.contents = UIColor(red: 0.95, green: 0.91, blue: 0.84, alpha: 1)

        let places: [Place] = []

        // The grass, the streets and the sidewalks.
        let ground = boxNode(groundSize, 0.2, groundSize, grassMaterial)
        place(ground, 0, -0.1, 0, in: root)

        let roadAlong = boxNode(roadHalf * 2, 0.06, groundSize, roadMaterial)
        place(roadAlong, 0, 0.03, 0, in: root)
        let roadAcross = boxNode(roadHalf * 2, 0.06, groundSize, roadMaterial)
        place(roadAcross, 0, 0.03, 0, rotY: .pi / 2, in: root)

        let walkDepth = walkHalf - roadHalf
        let walkMid = Double(roadHalf) + Double(walkDepth) / 2
        let sideLength = Double(groundSize) / 2 - Double(walkHalf)
        let sideMid = Double(groundSize) / 4 + Double(walkHalf) / 2
        for side in [-1.0, 1.0] {
            let along = boxNode(groundSize, 0.1, walkDepth, pavingAlongMaterial)
            place(along, 0, 0.05, side * walkMid, in: root)
            for end in [-1.0, 1.0] {
                let across = boxNode(walkDepth, 0.1, CGFloat(sideLength), pavingAcrossMaterial)
                place(across, side * walkMid, 0.05, end * sideMid, in: root)
            }
        }

        // Crosswalks on the four approaches to the middle of town.
        for side in [-1.0, 1.0] {
            for i in -2...2 {
                let stripes = boxNode(walkDepth - 0.2, 0.02, 0.5, whiteMaterial)
                place(stripes, side * walkMid, 0.065, Double(i) * 1.1, in: root)
                let stripesZ = boxNode(0.5, 0.02, walkDepth - 0.2, whiteMaterial)
                place(stripesZ, Double(i) * 1.1, 0.065, side * walkMid, in: root)
            }
        }

        // The shops.
        for def in shopDefs {
            let group = SCNNode()
            let height = 3.0
            place(boxNode(shopWidth, height, shopDepth, plasterMaterial), 0, height / 2, 0, in: group)
            place(boxNode(shopWidth + 0.3, 0.3, shopDepth + 0.3, slateMaterial), 0, height + 0.15, 0, in: group)
            place(boxNode(2.8, 0.62, 0.14, slateMaterial), 0.5, height + 0.55, shopDepth / 2 + 0.02, in: group)
            let awningMaterial = SCNMaterial()
            awningMaterial.lightingModel = .blinn
            awningMaterial.diffuse.contents = def.awning
            let labelGeometry = SCNPlane(width: 2.7, height: 0.56)
            labelGeometry.firstMaterial = constantMaterial(shopSignImage(def.name, def.awning))
            let label = SCNNode(geometry: labelGeometry)
            place(label, 0.5, height + 0.55, shopDepth / 2 + 0.1, in: group)
            let awning = place(boxNode(shopWidth - 0.3, 0.14, 1.3, awningMaterial), 0, 2.5, shopDepth / 2 + 0.55, in: group)
            awning.eulerAngles.x = 0.24
            place(boxNode(2.1, 1.25, 0.12, glass), 0.75, 1.55, shopDepth / 2 + 0.02, in: group)
            place(boxNode(0.95, 1.9, 0.12, doorMaterial), -1.35, 0.95, shopDepth / 2 + 0.03, in: group)

            let rot = Float(def.rot)
            group.position = SCNVector3(Float(def.x), 0, Float(def.z))
            group.eulerAngles.y = rot
            root.addChildNode(group)
            let ax = def.x + sin(def.rot) * (Double(shopDepth) / 2 + 1.4)
            let az = def.z + cos(def.rot) * (Double(shopDepth) / 2 + 1.4)
            places.append(Place(name: def.name, kind: .shop, x: ax, z: az, say: def.say))
        }

        // The houses.
        for def in houseDefs {
            let group = SCNNode()
            let height: CGFloat = 3.4
            let wallMaterial = SCNMaterial()
            wallMaterial.lightingModel = .blinn
            wallMaterial.diffuse.contents = def.wall
            let roofMaterial = SCNMaterial()
            roofMaterial.lightingModel = .blinn
            roofMaterial.diffuse.contents = def.roof
            place(boxNode(houseWidth, height, houseDepth, wallMaterial), 0, height / 2, 0, in: group)
            let roof = SCNPyramid(width: houseWidth + 0.7, height: 1.9, length: houseDepth + 0.7)
            roof.firstMaterial = roofMaterial
            place(SCNNode(geometry: roof), 0, height + 0.95, 0, in: group)
            let chimneyMaterial = SCNMaterial()
            chimneyMaterial.lightingModel = .blinn
            chimneyMaterial.diffuse.contents = UIColor(red: 0.55, green: 0.29, blue: 0.23, alpha: 1)
            place(boxNode(0.5, 1.3, 0.5, chimneyMaterial), 1.4, height + 1.5, -1.0, in: group)
            place(boxNode(0.95, 1.85, 0.12, doorMaterial), 0, 0.93, houseDepth / 2 + 0.03, in: group)
            place(boxNode(1.5, 0.16, 0.8, slateMaterial), 0, 0.08, houseDepth / 2 + 0.45, in: group)
            for x in [-1.55, 1.55] {
                for y in [1.55, 2.65] {
                    place(boxNode(0.9, 0.9, 0.1, glass), x, y, houseDepth / 2 + 0.02, in: group)
                }
            }
            let rot = Float(def.rot)
            group.position = SCNVector3(Float(def.x), 0, Float(def.z))
            group.eulerAngles.y = rot
            root.addChildNode(group)
            let ax = def.x + sin(def.rot) * (Double(houseDepth) / 2 + 1.4)
            let az = def.z + cos(def.rot) * (Double(houseDepth) / 2 + 1.4)
            places.append(Place(name: def.name, kind: .house, x: ax, z: az, say: def.say))
        }

        // Everything that blocks the courier's way.
        var obstacles: [Obstacle] = []
        for def in shopDefs {
            obstacles.append(Obstacle(x: def.x, z: def.z, hx: Double(shopWidth) / 2, hz: Double(shopDepth) / 2))
        }
        for def in houseDefs {
            obstacles.append(Obstacle(x: def.x, z: def.z, hx: Double(houseWidth) / 2, hz: Double(houseDepth) / 2))
        }
        for (x, z, hx, hz) in [
            (-25.0, 9.0, 1.9, 1.9), (-28.5, 5.6, 1.8, 0.5), (-21.5, 5.6, 0.9, 1.0),
            (-22.0, 11.5, 1.4, 1.4), (-28.0, 11.8, 1.55, 1.55),
            (-29.9, 8.5, 0.5, 1.0), (-20.2, 8.5, 0.5, 1.0)
        ] {
            obstacles.append(Obstacle(x: x, z: z, hx: hx, hz: hz))
        }

        // The playground on the west side of the horizontal street.
        addPlayground(root, places: &places, glass: glass)

        // Trees out in the four corners.
        for tree in addTrees(root) {
            obstacles.append(Obstacle(x: tree.x, z: tree.z, hx: 0.35, hz: 0.35))
        }

        // Street lamps.
        let (lampBulb, lampHalo, lampSpots) = addLamps(root)
        for (x, z) in lampSpots {
            obstacles.append(Obstacle(x: x, z: z, hx: 0.22, hz: 0.22))
        }

        // The courier.
        let player = createPlayer()
        root.addChildNode(player.group)
        let shadow = makeBlobShadow()
        shadow.position = SCNVector3(0, 0.13, 6.5)
        root.addChildNode(shadow)

        let villagers = addTownsfolk(root)

        return TownWorld(
            scene: scene, ambient: ambient, sun: sun, sunNode: sunNode,
            skyNode: skyNode, skyMaterial: skyMaterial, sunDiscMaterial: sunDiscMaterial,
            clouds: clouds, cloudMaterial: cloudMaterial,
            lampBulb: lampBulb, lampHalo: lampHalo, windowGlass: glass,
            player: player, shadow: shadow, villagers: villagers, places: places,
            obstacles: obstacles
        )
    }

    // MARK: The playground

    private static func addPlayground(_ root: SCNNode, places: inout [Place], glass: SCNMaterial) {
        let group = SCNNode()
        root.addChildNode(group)
        let wood = blinnMaterial(UIColor(red: 0.69, green: 0.48, blue: 0.29, alpha: 1))
        let red = blinnMaterial(UIColor(red: 0.85, green: 0.33, blue: 0.31, alpha: 1))
        let yellow = blinnMaterial(UIColor(red: 0.95, green: 0.76, blue: 0.24, alpha: 1))
        let blue = blinnMaterial(UIColor(red: 0.29, green: 0.53, blue: 0.78, alpha: 1))
        let stone = blinnMaterial(UIColor(red: 0.73, green: 0.75, blue: 0.78, alpha: 1))
        let water = blinnMaterial(UIColor(red: 0.44, green: 0.76, blue: 0.91, alpha: 1))
        let sand = blinnMaterial(UIColor(red: 0.91, green: 0.84, blue: 0.66, alpha: 1))

        // Fountain.
        place(cylinderNode(1.8, 0.5, stone, segments: 16), -25, 0.25, 9, in: group)
        place(cylinderNode(1.45, 0.1, water, segments: 16), -25, 0.52, 9, in: group)
        place(cylinderNode(0.26, 1.5, stone, segments: 8), -25, 0.75, 9, in: group)
        let fountainTop = place(sphereNode(0.32, water), -25, 1.6, 9, in: group)
        fountainTop.name = "fountainWater"
        places.append(Place(name: "Fountain", kind: .play, x: -25, z: 6.5, say: "You dip your hand in the fountain — cool water."))

        // Swing set.
        for side in [-1.5, 1.5] {
            place(cylinderNode(0.08, 2.6, blue, segments: 6), -28.5 + side, 1.3, 5.6, in: group)
        }
        place(boxNode(3.4, 0.12, 0.12, blue), -28.5, 2.6, 5.6, in: group)
        for side in [-0.75, 0.75] {
            place(boxNode(0.04, 1.9, 0.04, stone), -28.5 + side, 1.55, 5.6, in: group)
            place(boxNode(0.5, 0.08, 0.24, red), -28.5 + side, 0.6, 5.6, in: group)
        }
        places.append(Place(name: "Swing", kind: .play, x: -28.5, z: 7.0, say: "You swing high on the swing — wheee!"))

        // Slide.
        place(boxNode(1.2, 0.2, 1.2, wood), -21.5, 2.0, 6.2, in: group)
        place(boxNode(0.9, 2.0, 0.9, yellow), -21.5, 1.0, 6.6, in: group)
        let ramp = place(boxNode(0.9, 0.14, 3.4, red), -21.5, 1.05, 4.4, in: group)
        ramp.eulerAngles.x = -0.55
        places.append(Place(name: "Slide", kind: .play, x: -21.5, z: 7.2, say: "You zip down the slide — wheee!"))

        // Roundabout.
        place(cylinderNode(1.4, 0.25, red, segments: 16), -22, 0.28, 11.5, in: group)
        place(cylinderNode(0.1, 1.1, yellow, segments: 8), -22, 0.95, 11.5, in: group)
        for angle in [0.0, .pi / 2, .pi, -.pi / 2] {
            place(boxNode(2.2, 0.08, 0.08, yellow), -22, 1.3, 11.5, rotY: angle, in: group)
        }
        places.append(Place(name: "Roundabout", kind: .play, x: -22, z: 9.6, say: "You spin round and round on the roundabout."))

        // Sandbox.
        for (dx, dz, w, d) in [(0.0, 1.3, 2.8, 0.25), (0.0, -1.3, 2.8, 0.25), (1.3, 0.0, 0.25, 2.4), (-1.3, 0.0, 0.25, 2.4)] {
            place(boxNode(CGFloat(w), 0.35, CGFloat(d), blue), -28 + dx, 0.18, 11.8 + dz, in: group)
        }
        place(boxNode(2.4, 0.3, 2.4, sand), -28, 0.15, 11.8, in: group)
        places.append(Place(name: "Sandbox", kind: .play, x: -28, z: 9.8, say: "You build a sand castle in the sandbox."))

        // Two benches.
        for x in [-29.9, -20.2] {
            place(boxNode(0.8, 0.1, 1.8, wood), x, 0.45, 8.5, in: group)
            place(boxNode(0.12, 0.55, 1.8, wood), x + (x < -25 ? -0.38 : 0.38), 0.75, 8.5, in: group)
            for dz in [-0.75, 0.75] {
                place(boxNode(0.7, 0.45, 0.12, stone), x, 0.22, 8.5 + dz, in: group)
            }
        }
        places.append(Place(name: "Bench", kind: .play, x: -28.3, z: 8.5, say: "You sit on the bench by the fountain and watch the clouds."))
        places.append(Place(name: "Bench", kind: .play, x: -21.4, z: 8.5, say: "You sit on the bench by the roundabout and listen to the birds."))

        // Flowers along the edge of the park.
        let blossoms = [UIColor(red: 0.97, green: 0.51, blue: 0.67, alpha: 1), UIColor(red: 0.96, green: 0.76, blue: 0.30, alpha: 1), UIColor.white, UIColor(red: 0.85, green: 0.56, blue: 0.94, alpha: 1)]
        let stem = blinnMaterial(UIColor(red: 0.25, green: 0.56, blue: 0.31, alpha: 1))
        for i in 0..<8 {
            let x = -29.0 + Double(i % 4) * 2.9 + (i > 3 ? 0.4 : 0)
            let z = i > 3 ? 13.9 : 3.9
            place(cylinderNode(0.03, 0.35, stem, segments: 5), x, 0.18, z, in: group)
            place(sphereNode(0.11, blinnMaterial(blossoms[i % blossoms.count])), x, 0.42, z, in: group)
        }
        _ = glass
    }

    private static func blinnMaterial(_ color: UIColor) -> SCNMaterial {
        let material = SCNMaterial()
        material.lightingModel = .blinn
        material.diffuse.contents = color
        return material
    }

    // MARK: Trees

    private static func addTrees(_ root: SCNNode) -> [(x: Double, z: Double)] {
        let trunkMaterial = blinnMaterial(UIColor(red: 0.42, green: 0.29, blue: 0.18, alpha: 1))
        let leafColors = [
            UIColor(red: 0.20, green: 0.50, blue: 0.26, alpha: 1),
            UIColor(red: 0.24, green: 0.56, blue: 0.29, alpha: 1),
            UIColor(red: 0.28, green: 0.60, blue: 0.30, alpha: 1)
        ]

        var state: UInt32 = 12345
        func rand() -> Double {
            state = state &* 1664525 &+ 1013904223
            return Double(state) / Double(UInt32.max)
        }

        // The spots that must stay clear: the buildings, the park, the shops'
        // and houses' doors.
        var clear: [(x: Double, z: Double, hx: Double, hz: Double)] = []
        for def in shopDefs { clear.append((def.x, def.z, Double(shopWidth) / 2 + 1.8, Double(shopDepth) / 2 + 1.8)) }
        for def in houseDefs { clear.append((def.x, def.z, Double(houseWidth) / 2 + 1.8, Double(houseDepth) / 2 + 1.8)) }
        let approach: [(Double, Double)] = shopDefs.map { def in
            (def.x + sin(def.rot) * (Double(shopDepth) / 2 + 1.4), def.z + cos(def.rot) * (Double(shopDepth) / 2 + 1.4))
        } + houseDefs.map { def in
            (def.x + sin(def.rot) * (Double(houseDepth) / 2 + 1.4), def.z + cos(def.rot) * (Double(houseDepth) / 2 + 1.4))
        }
        // The playground.
        let park: [(x: Double, z: Double, hx: Double, hz: Double)] = [
            (-25, 9, 2.5, 2.5), (-28.5, 5.6, 2.4, 1.3), (-21.5, 5.6, 1.6, 1.8),
            (-22, 11.5, 2.2, 2.2), (-28, 11.8, 2.3, 2.3), (-29.9, 8.5, 1.4, 1.8), (-20.2, 8.5, 1.4, 1.8)
        ]

        var placed: [(x: Double, z: Double, scale: Double)] = []
        var attempts = 0
        while placed.count < 26 && attempts < 500 {
            attempts += 1
            let x = (rand() - 0.5) * 62
            let z = (rand() - 0.5) * 62
            // Trees stand out in the four corners, so the middle of town stays
            // open to walk about in.
            if abs(x) < 14 || abs(z) < 14 { continue }
            if clear.contains(where: { abs(x - $0.x) < $0.hx + 1.8 && abs(z - $0.z) < $0.hz + 1.8 }) { continue }
            if park.contains(where: { abs(x - $0.x) < $0.hx + 1.8 && abs(z - $0.z) < $0.hz + 1.8 }) { continue }
            if approach.contains(where: { hypot(x - $0.0, z - $0.1) < 2.6 }) { continue }
            if placed.contains(where: { hypot(x - $0.x, z - $0.z) < 4.2 }) { continue }
            placed.append((x, z, 0.8 + rand() * 0.5))
        }

        for tree in placed {
            let node = SCNNode()
            let s = CGFloat(tree.scale)
            let trunk = place(cylinderNode(0.2 * s, 1.5 * s, trunkMaterial, segments: 6), 0, 0.75 * Double(s), 0, in: node)
            trunk.eulerAngles.y = Float(tree.x) * 10
            let leaf = leafColors[abs(Int(tree.x * 31 + tree.z * 17)) % leafColors.count]
            let canopy = place(sphereNode(1.0 * s, blinnMaterial(leaf)), 0, 2.4 * Double(s), 0, in: node)
            canopy.scale = SCNVector3(1.45 * s, 1.3 * s, 1.45 * s)
            node.position = SCNVector3(Float(tree.x), 0, Float(tree.z))
            root.addChildNode(node)
        }
        return placed.map { (x: $0.x, z: $0.z) }
    }

    // MARK: Lamps

    private static func addLamps(_ root: SCNNode) -> (SCNMaterial, SCNMaterial, [(Double, Double)]) {
        let poleMaterial = blinnMaterial(UIColor(red: 0.17, green: 0.19, blue: 0.23, alpha: 1))
        let bulbMaterial = constantMaterial(UIColor(red: 0.81, green: 0.78, blue: 0.71, alpha: 1))
        let haloMaterial = constantMaterial(UIColor(red: 1.0, green: 0.91, blue: 0.66, alpha: 1))
        haloMaterial.blendMode = .add
        haloMaterial.transparency = 0
        haloMaterial.writesToDepthBuffer = false
        haloMaterial.readsFromDepthBuffer = false

        var spots: [(Double, Double)] = []
        for sx in [-1.0, 1.0] {
            for sz in [-1.0, 1.0] {
                spots.append((sx * 4.4, sz * 12))
                spots.append((sx * 12, sz * 4.4))
                spots.append((sx * 4.4, sz * 24))
                spots.append((sx * 24, sz * 4.4))
            }
        }
        for (x, z) in spots {
            place(cylinderNode(0.11, 4.2, poleMaterial, segments: 6), x, 2.1, z, in: root)
            place(sphereNode(0.22, bulbMaterial), x, 4.3, z, in: root)
            place(sphereNode(0.75, haloMaterial), x, 4.3, z, in: root)
        }
        return (bulbMaterial, haloMaterial, spots)
    }

    // MARK: Villagers and the courier

    private static func addTownsfolk(_ root: SCNNode) -> [Villager] {
        let routes: [(start: (x: Double, z: Double), end: (x: Double, z: Double), coat: UIColor, hair: UIColor, skin: UIColor)] = [
            ((3.7, -18), (3.7, 18), UIColor(red: 0.42, green: 0.56, blue: 0.85, alpha: 1), UIColor(red: 0.23, green: 0.16, blue: 0.12, alpha: 1), UIColor(red: 0.95, green: 0.79, blue: 0.63, alpha: 1)),
            ((-3.7, 16), (-3.7, -16), UIColor(red: 0.85, green: 0.48, blue: 0.42, alpha: 1), UIColor(red: 0.17, green: 0.13, blue: 0.09, alpha: 1), UIColor(red: 0.91, green: 0.73, blue: 0.56, alpha: 1)),
            ((22, 3.7), (-22, 3.7), UIColor(red: 0.48, green: 0.72, blue: 0.42, alpha: 1), UIColor(red: 0.42, green: 0.29, blue: 0.16, alpha: 1), UIColor(red: 0.95, green: 0.79, blue: 0.63, alpha: 1)),
            ((18, -3.7), (-18, -3.7), UIColor(red: 0.73, green: 0.54, blue: 0.85, alpha: 1), UIColor(red: 0.12, green: 0.10, blue: 0.09, alpha: 1), UIColor(red: 0.85, green: 0.65, blue: 0.49, alpha: 1))
        ]
        var villagers: [Villager] = []
        for route in routes {
            let made = makePerson(coat: route.coat, hair: route.hair, skin: route.skin)
            made.group.position = SCNVector3(Float(route.start.x), 0.1, Float(route.start.z))
            root.addChildNode(made.group)
            villagers.append(Villager(node: made.group, rig: made.rig, legs: made.legs, arms: made.arms, start: route.start, end: route.end))
        }
        return villagers
    }

    private static func createPlayer() -> PlayerRig {
        let made = makePerson(
            coat: UIColor(red: 0.96, green: 0.76, blue: 0.17, alpha: 1),
            hair: UIColor(red: 0.35, green: 0.23, blue: 0.13, alpha: 1),
            skin: UIColor(red: 0.94, green: 0.77, blue: 0.61, alpha: 1),
            cap: UIColor(red: 0.85, green: 0.31, blue: 0.31, alpha: 1)
        )
        return PlayerRig(group: made.group, rig: made.rig, legs: made.legs, arms: made.arms)
    }

    private static func makePerson(coat: UIColor, hair: UIColor, skin: UIColor, cap: UIColor? = nil) -> (group: SCNNode, rig: SCNNode, legs: [SCNNode], arms: [SCNNode]) {
        let group = SCNNode()
        let rig = SCNNode()
        group.addChildNode(rig)

        let skinMat = blinnMaterial(skin)
        let coatMat = blinnMaterial(coat)
        let trousers = blinnMaterial(UIColor(red: 0.23, green: 0.27, blue: 0.33, alpha: 1))
        let shoes = blinnMaterial(UIColor(red: 0.17, green: 0.15, blue: 0.13, alpha: 1))
        let hairMat = blinnMaterial(hair)

        place(boxNode(0.48, 0.58, 0.28, coatMat), 0, 1.10, 0, in: rig)
        place(sphereNode(0.2, skinMat), 0, 1.6, 0, in: rig)
        let hairCap = SCNCylinder(radius: 0.205, height: 0.14)
        hairCap.radialSegmentCount = 12
        hairCap.firstMaterial = hairMat
        place(SCNNode(geometry: hairCap), 0, 1.78, 0, in: rig)
        if let cap {
            let capMat = blinnMaterial(cap)
            place(cylinderNode(0.2, 0.1, capMat), 0, 1.86, 0, in: rig)
            place(boxNode(0.3, 0.04, 0.2, capMat), 0, 1.83, 0.2, in: rig)
            let backpack = blinnMaterial(UIColor(red: 0.54, green: 0.35, blue: 0.23, alpha: 1))
            place(boxNode(0.36, 0.42, 0.18, backpack), 0, 1.14, -0.23, in: rig)
        }

        var legs: [SCNNode] = []
        for side in [-1.0, 1.0] {
            let leg = SCNNode()
            leg.position = SCNVector3(Float(0.13 * side), 0.82, 0)
            place(boxNode(0.16, 0.7, 0.18, trousers), 0, -0.35, 0, in: leg)
            place(boxNode(0.19, 0.12, 0.3, shoes), 0, -0.76, 0.05, in: leg)
            rig.addChildNode(leg)
            legs.append(leg)
        }
        var arms: [SCNNode] = []
        for side in [-1.0, 1.0] {
            let arm = SCNNode()
            arm.position = SCNVector3(Float(0.32 * side), 1.38, 0)
            place(boxNode(0.12, 0.5, 0.14, coatMat), 0, -0.25, 0, in: arm)
            place(sphereNode(0.075, skinMat), 0, -0.54, 0, in: arm)
            rig.addChildNode(arm)
            arms.append(arm)
        }
        return (group, rig, legs, arms)
    }

    private static func makeBlobShadow() -> SCNNode {
        let shadow = SCNPlane(width: 1.5, height: 1.5)
        let material = SCNMaterial()
        material.lightingModel = .constant
        material.diffuse.contents = image(128, 128) { context, size in
            let colors = [UIColor(white: 0, alpha: 0.5).cgColor, UIColor(white: 0, alpha: 0).cgColor] as CFArray
            if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1]) {
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                context.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: size.width / 2, options: [])
            }
        }
        material.blendMode = .add
        material.writesToDepthBuffer = false
        material.isDoubleSided = true
        shadow.firstMaterial = material
        let node = SCNNode(geometry: shadow)
        node.eulerAngles.x = -.pi / 2
        return node
    }
}
