"use strict";
/// <reference types="@figma/plugin-typings" />
// Show the UI with a fixed size
figma.showUI(__html__, { width: 400, height: 500 });
// Handle messages from the UI
figma.ui.onmessage = function (msg) {
    if (msg.type === 'generate') {
        var generatedCode = '';
        try {
            if (msg.subType === 'colors') {
                generatedCode = generateColors(msg.isSnippet);
            }
            else if (msg.subType === 'text') {
                generatedCode = generateTextTheme(msg.isSnippet);
            }
            else if (msg.subType === 'spacing') {
                generatedCode = generateSpacing(msg.isSnippet);
            }
            else if (msg.subType === 'theme') {
                generatedCode = generateTheme();
            }
        }
        catch (e) {
            generatedCode = "// Error generating code: ".concat(e.message);
            console.error(e);
        }
        // Send the generated code back to the UI
        figma.ui.postMessage({ type: 'generated-code', data: generatedCode });
    }
};
// --- HELPER FUNCTIONS ---
function toCamelCase(str) {
    return str
        .replace(/[^a-zA-Z0-9]/g, ' ')
        .replace(/(?:^\w|[A-Z]|\b\w)/g, function (word, index) {
        return index === 0 ? word.toLowerCase() : word.toUpperCase();
    })
        .replace(/\s+/g, '');
}
function rgbToHex(r, g, b) {
    var toHex = function (n) {
        var hex = Math.round(n * 255).toString(16);
        return hex.length === 1 ? '0' + hex : hex;
    };
    return "".concat(toHex(r)).concat(toHex(g)).concat(toHex(b)).toUpperCase();
}
function traverse(node, callback) {
    callback(node);
    if ('children' in node) {
        for (var _i = 0, _a = node.children; _i < _a.length; _i++) {
            var child = _a[_i];
            traverse(child, callback);
        }
    }
}
// --- GENERATORS ---
function generateColors(isSnippet) {
    if (isSnippet === void 0) { isSnippet = false; }
    var colors = new Map();
    // We track used names to avoid collisions for different hexes
    var usedNames = new Set();
    var processNode = function (node) {
        if ('fills' in node && node.fills !== figma.mixed && Array.isArray(node.fills)) {
            for (var _i = 0, _a = node.fills; _i < _a.length; _i++) {
                var fill = _a[_i];
                if (fill.type === 'SOLID') {
                    var hex = rgbToHex(fill.color.r, fill.color.g, fill.color.b);
                    // Determine a candidate name
                    var candidateName = toCamelCase(node.name);
                    var lowerName = node.name.toLowerCase();
                    // Heuristics for Semantic Names
                    if (lowerName.includes('primary') || lowerName.includes('button') || lowerName.includes('brand') || lowerName.includes('action')) {
                        candidateName = 'PrimaryColor';
                    }
                    else if (lowerName.includes('background') || lowerName.includes('scaffold') || lowerName.includes('screen') || lowerName.includes('bg')) {
                        candidateName = 'BackgroundColor';
                    }
                    else if (lowerName.includes('hint') || lowerName.includes('placeholder')) {
                        candidateName = 'HintTextColor';
                    }
                    else if (node.type === 'TEXT' || lowerName.includes('text') || lowerName.includes('label') || lowerName.includes('title') || lowerName.includes('body')) {
                        // General text color fallback
                        candidateName = 'TextColor';
                    }
                    // Fallback if name is generic
                    if (!candidateName || candidateName.startsWith('frame') || candidateName.startsWith('rectangle') || candidateName.startsWith('vector') || candidateName === 'text') {
                        // If we already decided it's a semantic name, keep it. Else use hex.
                        if (!['PrimaryColor', 'BackgroundColor', 'HintTextColor', 'TextColor'].includes(candidateName)) {
                            candidateName = "color".concat(hex);
                        }
                    }
                    // Logic: 
                    // 1. If Hex is new: Assign candidateName. Check collision.
                    // 2. If Hex exists: Keep existing name? Or upgrade it? 
                    //    (Let's stick to first found for stability, or prefer semantic names)
                    if (!colors.has(hex)) {
                        // Collision resolution
                        var finalName = candidateName;
                        var counter = 1;
                        while (usedNames.has(finalName)) {
                            // Check if the collision is because *this* hex is actually already named differently? 
                            // No, we already checked names.has(hex). This is a DIFFERENT hex wanting SAME name.
                            // Only resolve collision if specific semantic name? 
                            // Example: Two buttons with diff hexes. First gets PrimaryColor. Second gets PrimaryColor2.
                            counter++;
                            finalName = "".concat(candidateName).concat(counter);
                        }
                        colors.set(hex, finalName);
                        usedNames.add(finalName);
                    }
                    else {
                        // Hex exists. Check if current candidate is "better" than stored name?
                        // E.g. stored "colorFF0000" but now we found "PrimaryColor".
                        var existingName = colors.get(hex);
                        if (existingName.startsWith('color') && !candidateName.startsWith('color')) {
                            // Upgrade!
                            usedNames.delete(existingName);
                            // Collision check for new name
                            var finalName = candidateName;
                            var counter = 1;
                            while (usedNames.has(finalName)) {
                                counter++;
                                finalName = "".concat(candidateName).concat(counter);
                            }
                            colors.set(hex, finalName);
                            usedNames.add(finalName);
                        }
                    }
                }
            }
        }
    };
    if (figma.currentPage.selection.length > 0) {
        for (var _i = 0, _a = figma.currentPage.selection; _i < _a.length; _i++) {
            var node = _a[_i];
            traverse(node, processNode);
        }
    }
    else {
        traverse(figma.currentPage, processNode);
    }
    // Sort: Semantic names first? Or Alphabetical?
    // Let's sort Semantic specific ones to top
    var semanticOrder = ['PrimaryColor', 'BackgroundColor', 'TextColor', 'HintTextColor'];
    var sortedEntries = Array.from(colors.entries()).sort(function (a, b) {
        var nameA = a[1];
        var nameB = b[1];
        var indexA = semanticOrder.indexOf(nameA);
        var indexB = semanticOrder.indexOf(nameB);
        if (indexA !== -1 && indexB !== -1)
            return indexA - indexB; // Both semantic -> specific order
        if (indexA !== -1)
            return -1; // A is semantic -> top
        if (indexB !== -1)
            return 1; // B is semantic -> top
        return nameA.localeCompare(nameB); // Alphabetical
    });
    var code = '';
    if (!isSnippet) {
        code += "import 'dart:ui';\nimport 'package:flutter/material.dart';\n\nclass AppColors {\n";
    }
    for (var _b = 0, sortedEntries_1 = sortedEntries; _b < sortedEntries_1.length; _b++) {
        var _c = sortedEntries_1[_b], hex = _c[0], name = _c[1];
        code += "  static const Color ".concat(name, " = Color(0xFF").concat(hex, ");\n");
    }
    if (!isSnippet) {
        code += "}\n";
    }
    return code;
}
function generateSpacing(isSnippet) {
    if (isSnippet === void 0) { isSnippet = false; }
    var spaces = new Set();
    var processNode = function (node) {
        if ('itemSpacing' in node && node.itemSpacing > 0) {
            spaces.add(node.itemSpacing);
        }
        if ('paddingLeft' in node && node.paddingLeft > 0)
            spaces.add(node.paddingLeft);
        if ('paddingRight' in node && node.paddingRight > 0)
            spaces.add(node.paddingRight);
        if ('paddingTop' in node && node.paddingTop > 0)
            spaces.add(node.paddingTop);
        if ('paddingBottom' in node && node.paddingBottom > 0)
            spaces.add(node.paddingBottom);
    };
    if (figma.currentPage.selection.length > 0) {
        for (var _i = 0, _a = figma.currentPage.selection; _i < _a.length; _i++) {
            var node = _a[_i];
            traverse(node, processNode);
        }
    }
    else {
        traverse(figma.currentPage, processNode);
    }
    var sortedSpaces = Array.from(spaces).sort(function (a, b) { return a - b; });
    var code = '';
    if (!isSnippet) {
        code += "class AppSpacing {\n";
    }
    for (var _b = 0, sortedSpaces_1 = sortedSpaces; _b < sortedSpaces_1.length; _b++) {
        var space = sortedSpaces_1[_b];
        // Ensure names are valid identifiers, e.g., 8.0 -> s8, 8.5 -> s8_5
        var name = "s".concat(space.toString().replace('.', '_'));
        code += "  static const double ".concat(name, " = ").concat(space, ";\n");
    }
    if (!isSnippet) {
        code += "}\n";
    }
    return code;
}
function mapFontWeight(style) {
    var s = style.toLowerCase();
    if (s.includes("thin"))
        return "FontWeight.w100";
    if (s.includes("light"))
        return "FontWeight.w300";
    if (s.includes("regular"))
        return "FontWeight.w400";
    if (s.includes("medium"))
        return "FontWeight.w500";
    if (s.includes("semibold"))
        return "FontWeight.w600";
    if (s.includes("bold"))
        return "FontWeight.w700";
    if (s.includes("black"))
        return "FontWeight.w900";
    return "FontWeight.w400";
}
function generateTextTheme(isSnippet) {
    if (isSnippet === void 0) { isSnippet = false; }
    var textThemeMap = {};
    // Specific material 3 styles we are looking for in layer names
    var stylesToFind = [
        'displayLarge', 'displayMedium', 'displaySmall',
        'headlineLarge', 'headlineMedium', 'headlineSmall',
        'titleLarge', 'titleMedium', 'titleSmall',
        'bodyLarge', 'bodyMedium', 'bodySmall',
        'labelLarge', 'labelMedium', 'labelSmall'
    ];
    var processNode = function (node) {
        var _a;
        if (node.type === 'TEXT') {
            // Clean up name to match our keys (camelCase)
            var name_1 = toCamelCase(node.name);
            // If name is empty or generic, try to make it valid
            if (!name_1 || name_1.trim() === '') {
                name_1 = "textStyle".concat(Object.keys(textThemeMap).length + 1);
            }
            // Check if this node is one of the desired text styles to see if we should prefer its name
            var match = stylesToFind.find(function (style) { return name_1.toLowerCase().includes(style.toLowerCase()); });
            // If found, use the standard name, otherwise use the generated name
            var key = match || name_1;
            if (!textThemeMap[key]) {
                if (node.characters.length === 0) {
                    // Skip empty text nodes to prevent errors
                    return;
                }
                // Handle mixed styles by taking the first character's style
                var fontSize = node.fontSize === figma.mixed
                    ? node.getRangeFontSize(0, 1)
                    : node.fontSize;
                var fontName = node.fontName === figma.mixed
                    ? node.getRangeFontName(0, 1)
                    : node.fontName;
                var fills = node.fills === figma.mixed
                    ? node.getRangeFills(0, 1)
                    : node.fills;
                var colorStr = 'Colors.black';
                if (Array.isArray(fills) && ((_a = fills[0]) === null || _a === void 0 ? void 0 : _a.type) === 'SOLID') {
                    var _b = fills[0].color, r = _b.r, g = _b.g, b = _b.b;
                    colorStr = "Color(0xFF".concat(rgbToHex(r, g, b), ")");
                }
                textThemeMap[key] = "    ".concat(key, ": TextStyle(\n      fontSize: ").concat(fontSize, ".sp,\n      fontWeight: ").concat(mapFontWeight(fontName.style), ",\n      color: ").concat(colorStr, ",\n      fontFamily: '").concat(fontName.family, "',\n    ),");
            }
        }
    };
    if (figma.currentPage.selection.length > 0) {
        for (var _i = 0, _a = figma.currentPage.selection; _i < _a.length; _i++) {
            var node = _a[_i];
            traverse(node, processNode);
        }
    }
    else {
        traverse(figma.currentPage, processNode);
    }
    var code = '';
    if (!isSnippet) {
        code += "import 'package:flutter/material.dart';\nimport 'package:flutter_screenutil/flutter_screenutil.dart';\nimport 'app_colors.dart';\n\nclass AppTextTheme {\n";
        code += "  static TextTheme get dark => TextTheme(\n";
    }
    // Sort by name
    var allKeys = Object.keys(textThemeMap).sort(function (a, b) {
        var indexA = stylesToFind.indexOf(a);
        var indexB = stylesToFind.indexOf(b);
        if (indexA !== -1 && indexB !== -1)
            return indexA - indexB;
        if (indexA !== -1)
            return -1;
        if (indexB !== -1)
            return 1;
        return a.localeCompare(b);
    });
    for (var _b = 0, allKeys_1 = allKeys; _b < allKeys_1.length; _b++) {
        var key = allKeys_1[_b];
        code += textThemeMap[key] + '\n\n';
    }
    if (!isSnippet) {
        code += "  );\n}\n";
    }
    return code;
}
function generateTheme() {
    return "import 'package:flutter/material.dart';\nimport 'app_colors.dart';\nimport 'app_text_theme.dart';\n\nclass AppTheme {\n  static ThemeData get darkTheme => ThemeData(\n    brightness: Brightness.dark,\n    primaryColor: AppColors.primaryColor, // Ensure this exists in AppColors\n    scaffoldBackgroundColor: AppColors.backgroundColor, // Ensure this exists\n    textTheme: AppTextTheme.dark,\n  );\n}";
}
