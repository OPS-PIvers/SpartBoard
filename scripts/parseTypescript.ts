import {
  SyntaxKind,
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isSpreadAssignment,
  isStringLiteralLikeNode,
  type Node,
  type ObjectLiteralElementLike,
  type SourceFile,
} from 'typescript/ast';
import { API } from 'typescript/sync';

let api: API | undefined;

export const typescriptApi = (): API => (api ??= new API());

export const parseTypescript = (fileName: string, text: string): SourceFile => {
  const retained = typescriptApi().createSourceFile(fileName, text);
  const { sourceFile } = retained;
  retained.dispose();
  return sourceFile;
};

export const literalPropertyName = (
  property: ObjectLiteralElementLike
): string | null => {
  if (isSpreadAssignment(property)) return null;
  const { name } = property;
  return isIdentifier(name) || isStringLiteralLikeNode(name) ? name.text : null;
};

const specifierOf = (node: Node): Node | undefined => {
  if (isImportDeclaration(node) || isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (isExternalModuleReference(node)) return node.expression;
  if (isImportTypeNode(node)) {
    return isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
  }
  if (!isCallExpression(node)) return undefined;
  const callee = node.expression;
  const loadsModule =
    callee.kind === SyntaxKind.ImportKeyword ||
    (isIdentifier(callee) && callee.text === 'require');
  return loadsModule ? node.arguments[0] : undefined;
};

export const importedSpecifiers = (source: SourceFile): string[] => {
  const found: string[] = [];
  const visit = (node: Node): void => {
    const specifier = specifierOf(node);
    if (specifier && isStringLiteralLikeNode(specifier)) {
      found.push(specifier.text);
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
};
