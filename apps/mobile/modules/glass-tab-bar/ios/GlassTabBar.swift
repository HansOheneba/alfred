import UIKit
internal import ExpoModulesCore

/// Apple's own tab bar as a plain view, so Alfred's button can sit beside it.
class GlassTabBar: Module {
  public func definition() -> ModuleDefinition {
    View(GlassTabBarView.self) {
      Events("onSelect")
      Prop("tabs") { (view, tabs: [GlassTab]) in view.show(tabs) }
      Prop("selected") { (view, index: Int) in view.selected = index }
      Prop("tint") { (view, color: UIColor) in view.bar.tintColor = color }
      Prop("ink") { (view, color: UIColor) in view.ink = color }
      OnViewDidUpdateProps { view in view.refresh() }
    }
  }
}

struct GlassTab: Record {
  @Field var label: String = ""
  @Field var icon: URL?
  @Field var selectedIcon: URL?
  @Field var scale: Double = 3
}

class GlassTabBarView: ExpoView, UITabBarDelegate {
  let bar = UITabBar()
  var selected = -1
  var ink = UIColor.label
  /// Apple draws the glass this far in from the sides and bottom of the bar.
  private static let margin: CGFloat = 21
  private let onSelect = EventDispatcher()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    bar.delegate = self
    addSubview(bar)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    bar.frame = CGRect(x: -Self.margin, y: 0, width: bounds.width + Self.margin * 2, height: bounds.height + Self.margin)
  }

  func show(_ tabs: [GlassTab]) {
    bar.items = tabs.enumerated().map { index, tab in
      let item = UITabBarItem(title: nil, image: nil, tag: index)
      item.accessibilityLabel = tab.label
      load(tab.icon, tab.scale) { item.image = $0 }
      load(tab.selectedIcon, tab.scale) { item.selectedImage = $0 }
      return item
    }
  }

  func refresh() {
    bar.unselectedItemTintColor = ink
    let item = bar.items?.first { $0.tag == selected }
    if bar.selectedItem !== item { bar.selectedItem = item }
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    onSelect(["index": item.tag])
  }

  /// The icons are files in the app, and come from the development server while developing.
  private func load(_ url: URL?, _ scale: Double, then use: @escaping (UIImage) -> Void) {
    guard let url else { return }
    let read = { (try? Data(contentsOf: url)).flatMap { UIImage(data: $0, scale: scale) }?.withRenderingMode(.alwaysTemplate) }
    if url.isFileURL {
      if let image = read() { use(image) }
      return
    }
    DispatchQueue.global().async {
      let image = read()
      DispatchQueue.main.async { if let image { use(image) } }
    }
  }
}
