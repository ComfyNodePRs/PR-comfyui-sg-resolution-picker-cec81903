import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const MODE_NEVER = 2;
const MODE_BYPASS = 4;

app.registerExtension({
    name: "SG.ResolutionPicker",
    async nodeCreated(node) {
        if (node.comfyClass === "SG_ResolutionPicker") {
            const enableSnapWidget = node.widgets.find(w => w.name === "enable_snap");
            const enableTargetResWidget = node.widgets.find(w => w.name === "enable_target_resolution");
            const enableARWidget = node.widgets.find(w => w.name === "enable_aspect_ratio");
            const pickClosestARWidget = node.widgets.find(w => w.name === "pick_closest_ar");
            const customARWidget = node.widgets.find(w => w.name === "custom_aspect_ratios");
            const arWidget = node.widgets.find(w => w.name === "aspect_ratio");

            // Store original aspect ratio values
            const defaultARValues = arWidget ? [...arWidget.options.values] : [];

            const updateAspectRatioDropdown = () => {
                if (!arWidget || !customARWidget) return;

                const customValue = customARWidget.value;
                let newValues = defaultARValues;

                if (customValue && customValue.trim()) {
                    newValues = customValue.split(",").map(x => x.trim()).filter(x => x !== "");
                }

                if (newValues.length > 0) {
                    arWidget.options.values = newValues;
                    // If current value is not in new list, pick the first one
                    if (!newValues.includes(arWidget.value)) {
                        arWidget.value = newValues[0];
                    }
                }
            };

            if (customARWidget) {
                const oldCallback = customARWidget.callback;
                customARWidget.callback = function (v) {
                    if (oldCallback) oldCallback.apply(this, arguments);
                    updateAspectRatioDropdown();
                };
            }

            // Initial sync
            setTimeout(() => updateAspectRatioDropdown(), 10);

            const isActive = (n) => n.mode !== MODE_NEVER && n.mode !== MODE_BYPASS;

            const getImageDimensions = () => {
                const imageInput = node.inputs.find(i => i.name === "image");
                if (imageInput && imageInput.link) {
                    const link = node.graph.links[imageInput.link];
                    if (link) {
                        const sourceNode = node.graph.getNodeById(link.origin_id);
                        if (sourceNode && isActive(sourceNode) && sourceNode.imgs && sourceNode.imgs.length > 0) {
                            const img = sourceNode.imgs[0];
                            return { width: img.naturalWidth, height: img.naturalHeight };
                        }
                    }
                }
                return null;
            };

            node.processResolution = async (doScale = null, doSnap = null, doAR = null) => {
                const widthWidget = node.widgets.find(w => w.name === "width");
                const heightWidget = node.widgets.find(w => w.name === "height");
                const snapWidget = node.widgets.find(w => w.name === "snap");
                const targetMPWidget = node.widgets.find(w => w.name === "target_resolution");
                const arWidget = node.widgets.find(w => w.name === "aspect_ratio");
                const pickClosestActualWidget = node.widgets.find(w => w.name === "pick_closest_ar");
                const customARWidget = node.widgets.find(w => w.name === "custom_aspect_ratios");

                if (widthWidget && heightWidget) {
                    let width = widthWidget.value;
                    let height = heightWidget.value;

                    const imgDims = getImageDimensions();
                    if (imgDims) {
                        width = imgDims.width;
                        height = imgDims.height;
                    }

                    // Use passed values or fall back to widget values
                    const finalScale = doScale !== null ? doScale : (enableTargetResWidget ? enableTargetResWidget.value : false);
                    const finalSnap = doSnap !== null ? doSnap : (enableSnapWidget ? enableSnapWidget.value : false);
                    const finalAR = doAR !== null ? doAR : (enableARWidget ? enableARWidget.value : false);

                    try {
                        const response = await api.fetchApi("/sg/process-resolution", {
                            method: "POST",
                            body: JSON.stringify({
                                width: width,
                                height: height,
                                snap: snapWidget ? snapWidget.value : 64,
                                target_mp: targetMPWidget ? targetMPWidget.value : 1.0,
                                aspect_ratio: arWidget ? arWidget.value : "1:1",
                                do_scale: finalScale,
                                do_snap: finalSnap,
                                do_ar: finalAR,
                                pick_closest_ar: pickClosestActualWidget ? pickClosestActualWidget.value : false,
                                custom_aspect_ratios: customARWidget ? customARWidget.value : ""
                            }),
                            headers: {
                                "Content-Type": "application/json"
                            }
                        });

                        if (response.ok) {
                            const data = await response.json();
                            widthWidget.value = data.width;
                            heightWidget.value = data.height;
                            if (arWidget && data.aspect_ratio) {
                                arWidget.value = data.aspect_ratio;
                            }
                            node.setDirtyCanvas(true);
                        }
                    } catch (error) {
                        console.error("Error processing resolution:", error);
                    }
                }
            };
            node.lastDetectedDims = { width: 0, height: 0 };

            node.checkImageDimensions = function () {
                const dims = getImageDimensions();
                if (dims) {
                    if (dims.width !== node.lastDetectedDims.width || dims.height !== node.lastDetectedDims.height) {
                        node.lastDetectedDims = { ...dims };
                        node.processResolution();
                    }
                } else if (node.lastDetectedDims.width !== 0) {
                    node.lastDetectedDims = { width: 0, height: 0 };
                }
            };

            node.startPolling = function () {
                if (node.pollingInterval) return;
                node.pollingInterval = setInterval(() => {
                    node.checkImageDimensions();
                }, 500);
            };

            node.stopPolling = function () {
                if (node.pollingInterval) {
                    clearInterval(node.pollingInterval);
                    node.pollingInterval = null;
                }
            };

            const onConnectionsChange = node.onConnectionsChange;
            node.onConnectionsChange = function (type, slot, connected, link_info) {
                if (onConnectionsChange) {
                    onConnectionsChange.apply(this, arguments);
                }

                const input = node.inputs[slot];
                if (type === 1 && input && input.name === "image") {
                    if (connected) {
                        setTimeout(() => {
                            node.checkImageDimensions();
                            node.startPolling();
                        }, 100);
                    } else {
                        node.stopPolling();
                        node.lastDetectedDims = { width: 0, height: 0 };
                    }
                }
            };


            const onRemoved = node.onRemoved;
            node.onRemoved = function () {
                if (onRemoved) onRemoved.apply(this, arguments);
                node.stopPolling();
            };

            // Initial check for existing connection
            const imageInput = node.inputs.find(i => i.name === "image");
            if (imageInput && imageInput.link) {
                node.startPolling();
                node.checkImageDimensions();
            }

            const shouldScale = () => enableTargetResWidget ? enableTargetResWidget.value : false;
            const shouldSnap = () => enableSnapWidget ? enableSnapWidget.value : false;
            const shouldAR = () => enableARWidget ? enableARWidget.value : false;

            node.addWidget("button", "Snap", null, () => node.processResolution(shouldScale(), true, shouldAR()));
            node.addWidget("button", "Scale to MP", null, () => node.processResolution(true, shouldSnap(), shouldAR()));
            node.addWidget("button", "Apply AR", null, () => node.processResolution(shouldScale(), shouldSnap(), true));
        }
    },
});
