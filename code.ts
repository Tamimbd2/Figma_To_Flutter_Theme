/// <reference types="@figma/plugin-typings" />

// Show the UI with a fixed size
figma.showUI(__html__, { width: 400, height: 500 });

// Handle messages from the UI
figma.ui.onmessage = msg => {
  if (msg.type === 'generate') {
    let generatedCode = '';

    try {
      if (msg.subType === 'colors') {
        generatedCode = generateColors(msg.isSnippet);
      } else if (msg.subType === 'text') {
        generatedCode = generateTextTheme(msg.isSnippet);
      } else if (msg.subType === 'spacing') {
        generatedCode = generateSpacing(msg.isSnippet);
      } else if (msg.subType === 'theme') {
        generatedCode = generateTheme();
      }
    } catch (e: any) {
      generatedCode = `// Error generating code: ${e.message}`;
      console.error(e);
    }

    // Send the generated code back to the UI
    figma.ui.postMessage({ type: 'generated-code', data: generatedCode });
  }
};

// --- HELPER FUNCTIONS ---

function toCamelCase(str: string): string {
  return str
    .replace(/[^a-zA-Z0-9]/g, ' ')
    .replace(/(?:^\w|[A-Z]|\b\w)/g, (word, index) => {
      return index === 0 ? word.toLowerCase() : word.toUpperCase();
    })
    .replace(/\s+/g, '');
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => {
    const hex = Math.round(n * 255).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  };
  return `${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function traverse(node: any, callback: (node: any) => void) {
  callback(node);
  if ('children' in node) {
    for (const child of node.children) {
      traverse(child, callback);
    }
  }
}

// --- GENERATORS ---

function generateColors(isSnippet: boolean = false): string {
  const colors: Map<string, string> = new Map();
  // We track used names to avoid collisions for different hexes
  const usedNames: Set<string> = new Set();

  const processNode = (node: any) => {
    if ('fills' in node && node.fills !== figma.mixed && Array.isArray(node.fills)) {
      for (const fill of node.fills) {
        if (fill.type === 'SOLID') {
          const hex = rgbToHex(fill.color.r, fill.color.g, fill.color.b);

          // Determine a candidate name
          let candidateName = toCamelCase(node.name);
          const lowerName = node.name.toLowerCase();

          // Heuristics for Semantic Names
          if (lowerName.includes('primary') || lowerName.includes('button') || lowerName.includes('brand') || lowerName.includes('action')) {
            candidateName = 'PrimaryColor';
          } else if (lowerName.includes('background') || lowerName.includes('scaffold') || lowerName.includes('screen') || lowerName.includes('bg')) {
            candidateName = 'BackgroundColor';
          } else if (lowerName.includes('hint') || lowerName.includes('placeholder')) {
            candidateName = 'HintTextColor';
          } else if (node.type === 'TEXT' || lowerName.includes('text') || lowerName.includes('label') || lowerName.includes('title') || lowerName.includes('body')) {
            // General text color fallback
            candidateName = 'TextColor';
          }

          // Fallback if name is generic
          if (!candidateName || candidateName.startsWith('frame') || candidateName.startsWith('rectangle') || candidateName.startsWith('vector') || candidateName === 'text') {
            // If we already decided it's a semantic name, keep it. Else use hex.
            if (!['PrimaryColor', 'BackgroundColor', 'HintTextColor', 'TextColor'].includes(candidateName)) {
              candidateName = `color${hex}`;
            }
          }

          // Logic: 
          // 1. If Hex is new: Assign candidateName. Check collision.
          // 2. If Hex exists: Keep existing name? Or upgrade it? 
          //    (Let's stick to first found for stability, or prefer semantic names)

          if (!colors.has(hex)) {
            // Collision resolution
            let finalName = candidateName;
            let counter = 1;
            while (usedNames.has(finalName)) {
              // Check if the collision is because *this* hex is actually already named differently? 
              // No, we already checked names.has(hex). This is a DIFFERENT hex wanting SAME name.

              // Only resolve collision if specific semantic name? 
              // Example: Two buttons with diff hexes. First gets PrimaryColor. Second gets PrimaryColor2.
              counter++;
              finalName = `${candidateName}${counter}`;
            }

            colors.set(hex, finalName);
            usedNames.add(finalName);
          } else {
            // Hex exists. Check if current candidate is "better" than stored name?
            // E.g. stored "colorFF0000" but now we found "PrimaryColor".
            const existingName = colors.get(hex)!;
            if (existingName.startsWith('color') && !candidateName.startsWith('color')) {
              // Upgrade!
              usedNames.delete(existingName);

              // Collision check for new name
              let finalName = candidateName;
              let counter = 1;
              while (usedNames.has(finalName)) {
                counter++;
                finalName = `${candidateName}${counter}`;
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
    for (const node of figma.currentPage.selection) {
      traverse(node, processNode);
    }
  } else {
    traverse(figma.currentPage, processNode);
  }

  // Sort: Semantic names first? Or Alphabetical?
  // Let's sort Semantic specific ones to top
  const semanticOrder = ['PrimaryColor', 'BackgroundColor', 'TextColor', 'HintTextColor'];

  const sortedEntries = Array.from(colors.entries()).sort((a, b) => {
    const nameA = a[1];
    const nameB = b[1];
    const indexA = semanticOrder.indexOf(nameA);
    const indexB = semanticOrder.indexOf(nameB);

    if (indexA !== -1 && indexB !== -1) return indexA - indexB; // Both semantic -> specific order
    if (indexA !== -1) return -1; // A is semantic -> top
    if (indexB !== -1) return 1; // B is semantic -> top

    return nameA.localeCompare(nameB); // Alphabetical
  });

  let code = '';
  if (!isSnippet) {
    code += `import 'dart:ui';\nimport 'package:flutter/material.dart';\n\nclass AppColors {\n`;
  }

  for (const [hex, name] of sortedEntries) {
    code += `  static const Color ${name} = Color(0xFF${hex});\n`;
  }

  if (!isSnippet) {
    code += `}\n`;
  }
  return code;
}

function generateSpacing(isSnippet: boolean = false): string {
  const spaces = new Set<number>();

  const processNode = (node: any) => {
    if ('itemSpacing' in node && node.itemSpacing > 0) {
      spaces.add(node.itemSpacing);
    }
    if ('paddingLeft' in node && node.paddingLeft > 0) spaces.add(node.paddingLeft);
    if ('paddingRight' in node && node.paddingRight > 0) spaces.add(node.paddingRight);
    if ('paddingTop' in node && node.paddingTop > 0) spaces.add(node.paddingTop);
    if ('paddingBottom' in node && node.paddingBottom > 0) spaces.add(node.paddingBottom);
  };

  if (figma.currentPage.selection.length > 0) {
    for (const node of figma.currentPage.selection) {
      traverse(node, processNode);
    }
  } else {
    traverse(figma.currentPage, processNode);
  }

  const sortedSpaces = Array.from(spaces).sort((a, b) => a - b);

  let code = '';
  if (!isSnippet) {
    code += `class AppSpacing {\n`;
  }

  for (const space of sortedSpaces) {
    // Ensure names are valid identifiers, e.g., 8.0 -> s8, 8.5 -> s8_5
    const name = `s${space.toString().replace('.', '_')}`;
    code += `  static const double ${name} = ${space};\n`;
  }

  if (!isSnippet) {
    code += `}\n`;
  }

  return code;
}


function mapFontWeight(style: string): string {
  const s = style.toLowerCase();
  if (s.includes("thin")) return "FontWeight.w100";
  if (s.includes("light")) return "FontWeight.w300";
  if (s.includes("regular")) return "FontWeight.w400";
  if (s.includes("medium")) return "FontWeight.w500";
  if (s.includes("semibold")) return "FontWeight.w600";
  if (s.includes("bold")) return "FontWeight.w700";
  if (s.includes("black")) return "FontWeight.w900";
  return "FontWeight.w400";
}

function generateTextTheme(isSnippet: boolean = false): string {
  const textThemeMap: Record<string, string> = {};

  // Specific material 3 styles we are looking for in layer names
  const stylesToFind = [
    'displayLarge', 'displayMedium', 'displaySmall',
    'headlineLarge', 'headlineMedium', 'headlineSmall',
    'titleLarge', 'titleMedium', 'titleSmall',
    'bodyLarge', 'bodyMedium', 'bodySmall',
    'labelLarge', 'labelMedium', 'labelSmall'
  ];

  const processNode = (node: any) => {
    if (node.type === 'TEXT') {
      // Clean up name to match our keys (camelCase)
      let name = toCamelCase(node.name);

      // If name is empty or generic, try to make it valid
      if (!name || name.trim() === '') {
        name = `textStyle${Object.keys(textThemeMap).length + 1}`;
      }

      // Check if this node is one of the desired text styles to see if we should prefer its name
      const match = stylesToFind.find(style => name.toLowerCase().includes(style.toLowerCase()));
      // If found, use the standard name, otherwise use the generated name
      const key = match || name;

      if (!textThemeMap[key]) {
        if (node.characters.length === 0) {
          // Skip empty text nodes to prevent errors
          return;
        }

        // Handle mixed styles by taking the first character's style
        const fontSize = node.fontSize === figma.mixed
          ? node.getRangeFontSize(0, 1)
          : node.fontSize;

        const fontName = node.fontName === figma.mixed
          ? node.getRangeFontName(0, 1)
          : node.fontName;

        const fills = node.fills === figma.mixed
          ? node.getRangeFills(0, 1)
          : node.fills;

        let colorStr = 'Colors.black';
        if (Array.isArray(fills) && fills[0]?.type === 'SOLID') {
          const { r, g, b } = fills[0].color;
          colorStr = `Color(0xFF${rgbToHex(r, g, b)})`;
        }

        textThemeMap[key] = `    ${key}: TextStyle(
      fontSize: ${fontSize}.sp,
      fontWeight: ${mapFontWeight(fontName.style)},
      color: ${colorStr},
      fontFamily: '${fontName.family}',
    ),`;
      }
    }
  };

  if (figma.currentPage.selection.length > 0) {
    for (const node of figma.currentPage.selection) {
      traverse(node, processNode);
    }
  } else {
    traverse(figma.currentPage, processNode);
  }

  let code = '';
  if (!isSnippet) {
    code += `import 'package:flutter/material.dart';\nimport 'package:flutter_screenutil/flutter_screenutil.dart';\nimport 'app_colors.dart';\n\nclass AppTextTheme {\n`;
    code += `  static TextTheme get dark => TextTheme(\n`;
  }

  // Sort by name
  const allKeys = Object.keys(textThemeMap).sort((a, b) => {
    const indexA = stylesToFind.indexOf(a);
    const indexB = stylesToFind.indexOf(b);
    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.localeCompare(b);
  });

  for (const key of allKeys) {
    code += textThemeMap[key] + '\n\n';
  }

  if (!isSnippet) {
    code += `  );\n}\n`;
  }
  return code;
}




function generateTheme(): string {
  return `import 'package:flutter/material.dart';
import 'app_colors.dart';
import 'app_text_theme.dart';

class AppTheme {
  static ThemeData get darkTheme => ThemeData(
    brightness: Brightness.dark,
    primaryColor: AppColors.primaryColor, // Ensure this exists in AppColors
    scaffoldBackgroundColor: AppColors.backgroundColor, // Ensure this exists
    textTheme: AppTextTheme.dark,
  );
}`;
}
