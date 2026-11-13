/**
 * The React reconciler for the host tree. The host config is adapted from `@opentui/react`
 * (MIT, see THIRD_PARTY_NOTICES.md): the same mode flags, scheduling hooks and priority
 * handling, with the mutation methods rewritten for this package's plain-object tree.
 *
 * Contract:
 * - One reconciler per copy of this package, like every React renderer. Its only state
 *   outside a mounted root is the current update priority, which React sets and reads back
 *   around a single update; it lives in the factory's closure, not at module scope.
 * - Only `<box>` and `<text>` exist. Any other intrinsic throws while React renders, and the
 *   error reaches the mount's `onError`.
 * - A string outside a `<text>` is kept in the tree and never painted. OpenTUI throws there;
 *   a dialog inside pi should survive a stray string.
 * - Nothing here writes to the console. `bindToConsole` exists because the reconciler reads
 *   it, but React only calls it from its default error loggers, and every root created by
 *   this package supplies its own.
 */
import { createContext } from "react";
import createReconciler, { type HostConfig } from "react-reconciler";
import {
	DefaultEventPriority,
	NoEventPriority,
} from "react-reconciler/constants.js";
import {
	appendChild,
	createElementNode,
	createTextNode,
	type HostContainer,
	type HostElement,
	type HostNode,
	type HostProps,
	type HostText,
	insertBefore,
	removeChild,
} from "./tree.js";

type TimeoutHandle = ReturnType<typeof setTimeout>;

/**
 * The reconciler's twenty type parameters, in its order. Hydration, forms, resources and
 * persistence are not supported, so their instance types are `never`.
 */
type Config = HostConfig<
	string, // Type
	HostProps, // Props
	HostContainer, // Container
	HostElement, // Instance
	HostText, // TextInstance
	never, // ActivityInstance
	never, // SuspenseInstance
	never, // HydratableInstance
	never, // FormInstance
	HostNode, // PublicInstance
	object, // HostContext
	never, // ChildSet
	TimeoutHandle, // TimeoutHandle
	-1, // NoTimeout
	null, // TransitionStatus
	null, // SuspendedState
	null, // RendererInspectionConfig
	never, // FormStateMarkerInstance
	never, // HoistableRoot
	never // Resource
>;

const ROOT_HOST_CONTEXT = Object.freeze({});

function createHostReconciler() {
	let currentUpdatePriority = NoEventPriority;

	const config: Config = {
		supportsMutation: true,
		supportsPersistence: false,
		supportsHydration: false,
		supportsMicrotasks: true,
		scheduleMicrotask: queueMicrotask,
		isPrimaryRenderer: true,
		rendererPackageName: "@underactive/pi-topping-opentui",
		// Only React DevTools reads this, and it is never attached. A real version here
		// would have to be edited at every lockstep release.
		rendererVersion: "0.0.0",
		extraDevToolsConfig: null,

		createInstance(type, props) {
			if (type !== "box" && type !== "text") {
				throw new Error(
					`<${type}> is not supported: only <box> and <text> can be rendered`,
				);
			}
			return createElementNode(type, props);
		},
		createTextInstance: (text) => createTextNode(text),
		appendInitialChild: appendChild,
		appendChild,
		appendChildToContainer: (container, child) =>
			appendChild(container.root, child),
		insertBefore,
		insertInContainerBefore: (container, child, before) =>
			insertBefore(container.root, child, before),
		removeChild,
		removeChildFromContainer: (container, child) =>
			removeChild(container.root, child),
		clearContainer(container) {
			container.root.children = [];
		},
		commitUpdate(instance, _type, _previous, next) {
			instance.props = next;
		},
		commitTextUpdate(textInstance, _previous, next) {
			textInstance.text = next;
		},
		hideInstance(instance) {
			instance.hidden = true;
		},
		unhideInstance(instance) {
			instance.hidden = false;
		},
		hideTextInstance(textInstance) {
			textInstance.hidden = true;
		},
		unhideTextInstance(textInstance) {
			textInstance.hidden = false;
		},
		finalizeInitialChildren: () => false,
		commitMount() {},
		shouldSetTextContent: () => false,
		detachDeletedInstance() {},

		prepareForCommit: () => null,
		resetAfterCommit: (container) => container.onCommit(),
		preparePortalMount() {},
		getRootHostContext: () => ROOT_HOST_CONTEXT,
		getChildHostContext: (parent) => parent,
		getPublicInstance: (instance) => instance,

		scheduleTimeout: (callback, delay) => setTimeout(callback, delay),
		cancelTimeout: (handle) => clearTimeout(handle),
		noTimeout: -1,

		setCurrentUpdatePriority(priority) {
			currentUpdatePriority = priority;
		},
		getCurrentUpdatePriority: () => currentUpdatePriority,
		resolveUpdatePriority: () =>
			currentUpdatePriority !== NoEventPriority
				? currentUpdatePriority
				: DefaultEventPriority,
		shouldAttemptEagerTransition: () => true,
		trackSchedulerEvent() {},
		resolveEventType: () => null,
		resolveEventTimeStamp: () => -1.1,

		NotPendingTransition: null,
		// React's public `Context` type hides the fields the reconciler's own context type
		// lists, so the two do not line up even though this is the object React expects.
		HostTransitionContext: createContext<null>(
			null,
		) as unknown as Config["HostTransitionContext"],
		resetFormInstance() {},
		requestPostPaintCallback() {},

		maySuspendCommit: () => false,
		maySuspendCommitOnUpdate: () => false,
		maySuspendCommitInSyncRender: () => false,
		preloadInstance: () => true,
		startSuspendingCommit: () => null,
		suspendInstance() {},
		suspendOnActiveViewTransition() {},
		waitForCommitToBeReady: () => null,
		getSuspendedCommitReason: () => null,

		getInstanceFromNode: () => null,
		beforeActiveInstanceBlur() {},
		afterActiveInstanceBlur() {},
		prepareScopeUpdate() {},
		getInstanceFromScope: () => null,
		bindToConsole: () => () => {},
	};

	return createReconciler(config);
}

/** The reconciler every mount in this copy of the package shares. */
export const reconciler = createHostReconciler();

/** A root as `createContainer` returns it. The reconciler types it as opaque. */
export type FiberRoot = ReturnType<typeof reconciler.createContainer>;
